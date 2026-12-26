#!/bin/sh
# Copies the app's web assets into www/ for Capacitor: the Safar tracker and its bundled station and route data.
# The page is put together as one file from safar/index.html, safar/app.css and safar/js/ (safar/assemble.cjs).
set -e
cd "$(dirname "$0")/.."
rm -rf www && mkdir -p www
node safar/assemble.cjs www/index.html
cp safar/stations.json safar/osm-stations.json safar/edges.json safar/osm-station-routes.json safar/track-links.json safar/ir-codes.json www/
