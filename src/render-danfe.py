"""Render the NF-e XML locally. One renderer serves every document in a batch."""
import base64
import json
import sys
from zipfile import ZIP_STORED, ZipFile

from brazilfiscalreport.danfe import Danfe, DanfeConfig


def pdf_bytes(record):
    if "summary" in record:
        return base64.b64decode(record["summary"], validate=True)
    config = DanfeConfig(watermark_cancelled=record["cancelled"])
    return bytes(Danfe(xml=record["xml"], config=config).output())


def main():
    records = (json.loads(line) for line in sys.stdin.buffer)
    if sys.argv[1] == "pdf":
        sys.stdout.buffer.write(pdf_bytes(next(records)))
        return
    with ZipFile(sys.stdout.buffer, "w", compression=ZIP_STORED) as archive:
        for record in records:
            archive.writestr(record["name"], pdf_bytes(record))


if __name__ == "__main__":
    main()
