"""Send the receipt PDF to the customer's WhatsApp - only if the number is a valid WhatsApp account.

Provider: GREEN-API (https://green-api.com). Configure in .env:
    GREEN_API_URL=https://XXXX.api.greenapi.com          (apiUrl from the console)
    GREEN_API_MEDIA_URL=https://XXXX.media.greenapi.com  (mediaUrl from the console)
    GREEN_API_INSTANCE=1101234567                        (idInstance)
    GREEN_API_TOKEN=xxxxxxxx                             (apiTokenInstance)
    RECEIPT_LANG=en                                      (en | ur, optional)
Without these the sender runs in dry-run mode: every check is logged, nothing is sent.

Validation, in order:
  1. number format   -> 'invalid_number'  (not sent)
  2. checkWhatsapp   -> 'not_on_whatsapp' (not sent)
  3. sendFileByUpload-> 'sent' (with WhatsApp message id) or 'error'
"""
import os
import re
import threading
import time

import requests

from . import db

TIMEOUT = 20


def cfg():
    return {k: os.environ.get(v, "").strip().rstrip("/") for k, v in {
        "url": "GREEN_API_URL", "media": "GREEN_API_MEDIA_URL",
        "id": "GREEN_API_INSTANCE", "token": "GREEN_API_TOKEN"}.items()}


def configured():
    c = cfg()
    return bool(c["url"] and c["id"] and c["token"])


def wa_number(phone):
    """'+92-300-5550192' / '03005550192' -> '923005550192'. None if not a valid mobile number."""
    d = re.sub(r"\D", "", phone or "")
    if d.startswith("0092"):
        d = d[2:]
    if d.startswith("03") and len(d) == 11:
        d = "92" + d[1:]
    if d.startswith("92"):
        return d if re.fullmatch(r"923\d{9}", d) else None  # Pakistani mobiles only (landlines have no WhatsApp)
    return d if re.fullmatch(r"[1-9]\d{9,14}", d) else None


def _u(path, media=False):
    c = cfg()
    base = (c["media"] or c["url"]) if media else c["url"]
    return f"{base}/waInstance{c['id']}/{path}/{c['token']}"


def state():
    if not configured():
        return {"mode": "dry_run", "state": "not configured"}
    try:
        r = requests.get(_u("getStateInstance"), timeout=TIMEOUT)
        return {"mode": "live", "state": r.json().get("stateInstance", r.text[:100])}
    except Exception as e:
        return {"mode": "live", "state": f"error: {e}"}


class SendBlocked(Exception):
    pass


def _explain(r):
    if r.status_code == 466:
        return "GREEN-API free plan limit reached (Developer plan: 3 chats per month) - upgrade or use an allowed number"
    if r.status_code in (401, 403):
        return "GREEN-API rejected the instance id/token - check .env"
    if "notAuthorized" in r.text or "not authorized" in r.text.lower():
        return "WhatsApp not linked to the instance yet - scan the QR code in console.green-api.com"
    return f"HTTP {r.status_code}: {r.text[:200]}"


def check_whatsapp(number):
    r = requests.post(_u("checkWhatsapp"), json={"phoneNumber": int(number)}, timeout=TIMEOUT)
    if r.status_code != 200:
        raise SendBlocked(_explain(r))
    return bool(r.json().get("existsWhatsapp"))


def _record(order_id, version, phone, status, detail="", provider_id=None):
    db.run("""INSERT INTO deliveries (order_id, version, phone, status, detail, provider_id)
              VALUES (%s,%s,%s,%s,%s,%s)""", (order_id, version, phone, status, detail[:500], provider_id))


def _trace(phone, order_id, payload):
    db.run("""INSERT INTO traces (message_id, phone, step, payload) VALUES (
              (SELECT MAX(id) FROM messages WHERE phone=%s AND direction='in'), %s, '9. whatsapp receipt', %s)""",
           (phone, phone, db.J({"order_id": order_id, **payload})))


def send_receipt(order_id, lang=None):
    """Synchronous: validate the number, then send the receipt PDF with the confirmation text as caption."""
    from . import bot, invoice  # local import: avoids circular import
    o = db.one("SELECT * FROM orders WHERE id=%s", (order_id,))
    if not o or not o["version"]:
        return {"status": "error", "detail": "order not confirmed"}
    phone, ver = o["phone"], o["version"]
    lang = lang or os.environ.get("RECEIPT_LANG", "en")
    num = wa_number(phone)
    t0 = time.time()

    def done(status, detail="", pid=None):
        _record(order_id, ver, phone, status, detail, pid)
        _trace(phone, order_id, {"version": ver, "number": num, "status": status, "detail": detail,
                                 "provider": "green-api" if configured() else "dry-run",
                                 "ms": int((time.time() - t0) * 1000)})
        return {"status": status, "detail": detail, "provider_id": pid}

    if not num:
        return done("invalid_number", f"'{phone}' is not a valid mobile number - receipt not sent")
    if not configured():
        return done("dry_run", f"would check {num} on WhatsApp and send receipt v{ver} ({lang}) - GREEN_API_* not set")
    st = state()["state"]
    if st != "authorized":
        return done("error", f"WhatsApp instance is '{st}' - link a phone (QR code) in console.green-api.com; receipt not sent")
    try:
        if not check_whatsapp(num):
            return done("not_on_whatsapp", f"{num} has no WhatsApp account - receipt not sent")
        pdf = invoice.build(order_id, lang)
        files = {"file": (f"receipt_order{order_id}_v{ver}_{lang}.pdf", pdf, "application/pdf")}
        caption = re.sub(r"\nInvoice: .*$", "\n📎 Receipt attached", bot.whatsapp_text(order_id))
        data = {"chatId": f"{num}@c.us", "caption": caption,
                "fileName": f"receipt_order{order_id}_v{ver}_{lang}.pdf"}
        r = requests.post(_u("sendFileByUpload", media=True), data=data, files=files, timeout=60)
        if r.status_code != 200:
            return done("error", _explain(r))
        return done("sent", f"receipt v{ver} ({lang}) sent to {num}", r.json().get("idMessage"))
    except SendBlocked as e:
        return done("error", str(e))
    except Exception as e:
        return done("error", str(e)[:300])


def queue_receipt(order_id):
    """Fire-and-forget so the chat reply is not delayed by WhatsApp."""
    threading.Thread(target=send_receipt, args=(order_id,), daemon=True).start()
