# OpenStreetMap attribution

Contains data from OpenStreetMap, © OpenStreetMap contributors.
OpenStreetMap data is available under the Open Database License (ODbL):
https://www.openstreetmap.org/copyright and
https://opendatacommons.org/licenses/odbl/1-0/.

Source: [Geofabrik India extract](https://download.geofabrik.de/asia/india.html).
Geofabrik distributes extracts of OpenStreetMap data; see its
[data use notice](https://www.geofabrik.de/data/shapefiles.html).

The extract and graph retain OSM identifiers and are OSM-derived databases.
Observe ODbL attribution, source availability and share-alike requirements
when using or redistributing them. Separately assess the rights in other data
before combining or distributing it. The WIMT-derived IRSD station archive is
not covered by the OSM licence.

The optional station-candidate CSV is based on the DataMeet-derived station
catalog used by Safar (identified by the app as CC0) and contains OSM-derived
IDs/tags/track relationships under ODbL. Approximate fallback stations are
identified separately in the CSV and are not represented as DataMeet records.
No WIMT/IRSD records are included in OSM releases.

857 positions in that catalog were themselves taken from OSM (stations DataMeet had placed
on top of a neighbouring station, off the railway, or out of their line's order, ones
where Wikidata's own position agrees with OSM's, one a user who travels the line found
wrong in DataMeet, and ones more than a kilometre from DataMeet's place where OSM's spot
has the same name and lies on the track, in its line's order and on no other station;
moved-stations.json lists each); for those the comparison is not independent.
