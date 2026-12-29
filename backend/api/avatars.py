"""Accept only bounded, non-interlaced RGB(A) PNGs produced by the cropper."""

import uuid
import zlib
from struct import pack, unpack

from django.core.files.base import ContentFile
from rest_framework.exceptions import ValidationError


def chunk(tag, data):
    return pack('>I', len(data)) + tag + data + pack('>I', zlib.crc32(tag + data))


def avatar(upload):
    invalid = ValidationError({'avatar': 'Выберите PNG до 2 МБ и 1024 × 1024.'})
    signature = b'\x89PNG\r\n\x1a\n'
    if upload.size > 2 * 1024**2 or upload.read(8) != signature:
        raise invalid
    data = bytearray()
    header = None
    for _ in range(512):
        raw = upload.read(8)
        if len(raw) != 8:
            raise invalid
        size, tag = unpack('>I4s', raw)
        if size > upload.size:
            raise invalid
        body = upload.read(size)
        if len(body) != size or upload.read(4) != pack('>I', zlib.crc32(tag + body)):
            raise invalid
        if header is None:
            if tag != b'IHDR' or size != 13:
                raise invalid
            header = body
            w, h, depth, color, compression, filtering, interlace = unpack('>IIBBBBB', body)
            if (
                not (1 <= w <= 1024 and 1 <= h <= 1024 and depth == 8 and color in (2, 6))
                or compression
                or filtering
                or interlace
            ):
                raise invalid
            stride = 1 + w * (3 if color == 2 else 4)
        elif tag == b'IDAT':
            data.extend(body)
        elif tag == b'IEND':
            break
        elif tag[0] < 97:
            raise invalid
    else:
        raise invalid
    stream = zlib.decompressobj()
    try:
        pixels = stream.decompress(data, stride * h + 1)
    except zlib.error:
        raise invalid from None
    if not stream.eof or len(pixels) != stride * h or max(pixels[::stride]) > 4:
        raise invalid
    clean = (
        signature + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(pixels)) + chunk(b'IEND', b'')
    )
    return ContentFile(clean, name=uuid.uuid4().hex + '.png')
