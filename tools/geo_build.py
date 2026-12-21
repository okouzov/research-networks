"""Build member/geo/country.bin (IP address -> country) from the free DB-IP "IP to Country Lite" table.
Source: https://db-ip.com/db/download/ip-to-country-lite  (licence CC BY 4.0 -- "IP Geolocation by DB-IP").
Usage:  python tools/geo_build.py dbip-country-lite-YYYY-MM.csv.gz
Format: "NRNGEO1\\0" + count of IPv4 ranges (uint32 BE) + count of IPv6 ranges (uint32 BE),
        then IPv4 starts (4 bytes) + country (2 bytes), then IPv6 starts (16 bytes) + country (2 bytes), all sorted.
Gaps between ranges are filled with "ZZ" (unknown), so a lookup of "the last range starting at or below" is exact.
member/stats.php reads it with a binary search; the IP address is never stored."""
import csv, gzip, io, ipaddress, os, struct, sys

src = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'member', 'geo', 'country.bin')
v4, v6 = [], []
with gzip.open(src, 'rt', encoding='utf-8', newline='') as f:
    for a, b, cc in csv.reader(f):
        s, e = ipaddress.ip_address(a), ipaddress.ip_address(b)
        (v4 if s.version == 4 else v6).append((int(s), int(e), (cc or 'ZZ')[:2].upper()))

def pack(rows, size):
    rows.sort(); res = []; nxt = 0
    for s, e, cc in rows:
        if s > nxt: res.append((nxt, 'ZZ'))
        if res and res[-1][1] == cc and s <= nxt: pass        # same country continues: merge
        else: res.append((s, cc))
        nxt = max(nxt, e + 1)
    if nxt < (1 << (size * 8)): res.append((nxt, 'ZZ'))
    return b''.join(s.to_bytes(size, 'big') + cc.encode('ascii') for s, cc in res), len(res)

b4, n4 = pack(v4, 4); b6, n6 = pack(v6, 16)
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, 'wb') as f:
    f.write(b'NRNGEO1\0' + struct.pack('>II', n4, n6) + b4 + b6)
print(f'{out}: IPv4 {n4} ranges, IPv6 {n6} ranges, {os.path.getsize(out) / 1048576:.1f} MB')
