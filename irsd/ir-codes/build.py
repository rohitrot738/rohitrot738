"""Builds safar/ir-codes.json, the list the GDR box (Train details) picks a station or siding from: Indian Railways'
station codes, which name every station and halt and also cabins, yards, goods sheds and sidings. Each entry is
[code, name] or [code, name, zone]; the app searches it by code and by name.

    python3 irsd/ir-codes/build.py <list_of_stations.json> safar/ir-codes.json

The source is a JSON list of {"station_code", "station_name", "region_code"}: Indian Railways' list of station codes
as published in the public dataset dev/list_of_stations.json of github.com/RithikBruh/IRCTC_delay (13,147 entries,
no licence stated; the codes and names are Indian Railways' own). It is tidied:
- a code is upper case, and one that is not a code (letters and digits, up to 6, starting with a letter) is dropped;
- a name loses spaces at its ends and runs of spaces;
- the region becomes the zone's usual short name (EC: ECR, SEC: SECR, ...); one that is not a zone is left out;
- an entry given twice (code, name and zone the same) is kept once. A code given two names keeps both: the list has
  a few (KUR is Khurda Road Jn. and also a siding's), and the user picks the one meant.
"""
import json
import re
import sys

ZONES = {
    'NR': 'NR', 'WR': 'WR', 'SR': 'SR', 'CR': 'CR', 'ER': 'ER', 'SC': 'SCR', 'EC': 'ECR', 'NW': 'NWR', 'NF': 'NFR',
    'ECo': 'ECoR', 'SE': 'SER', 'NE': 'NER', 'NC': 'NCR', 'SW': 'SWR', 'SEC': 'SECR', 'WC': 'WCR', 'KR': 'KR',
    'DFC': 'DFC',
}
CODE = re.compile(r'[A-Z][A-Z0-9]{0,5}')


def build(rows):
    out, seen = [], set()
    for row in rows:
        code = str(row.get('station_code') or '').strip().upper()
        name = re.sub(r'\s+', ' ', str(row.get('station_name') or '')).strip()
        zone = ZONES.get(str(row.get('region_code') or '').strip(), '')
        if not CODE.fullmatch(code) or not name or (code, name, zone) in seen:
            continue
        seen.add((code, name, zone))
        out.append([code, name, zone] if zone else [code, name])
    out.sort(key=lambda entry: (entry[0], entry[1]))
    return out


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    with open(sys.argv[1], encoding='utf-8') as source:
        entries = build(json.load(source))
    # One entry a line, so that a change to the list shows line by line.
    with open(sys.argv[2], 'w', encoding='utf-8') as target:
        target.write('[\n' + ',\n'.join(json.dumps(entry, ensure_ascii=False, separators=(',', ':')) for entry in entries)
                     + '\n]\n')
    print(f'{len(entries)} codes, {sum(len(entry) == 3 for entry in entries)} with their zone')


if __name__ == '__main__':
    main()
