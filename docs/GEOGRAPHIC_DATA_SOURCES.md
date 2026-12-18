# Geographic data sources

Reviewed 15 December 2026; legacy public asset removal recorded 17 December 2026; offline city reference added 18 December 2026. The three Natural Earth derivatives below are included. GeoJSON files supplied by a user belong to that user's local session. This review does not give the project a software license or certify a map for use in every jurisdiction.

## Removed legacy public files (17 December 2026)

`public/geo/world-countries.geojson` (838,726 bytes; full upstream Admin-0 input) and `public/geo/india-states.geojson` (192,640 bytes; Natural Earth-style Admin-1 for India) were confirmed unused by app code, tests, runtime configuration and browser QA, then removed from the repository and production build in local commit `e171d9af836876165d96218d8933246646728dc2`. A fresh build has no `dist/geo/` directory and no references to either file. The restricted 169-feature country layer, background land layer, eight-country exclusion (India, Pakistan, China, Nepal, Bhutan, Myanmar, Bangladesh, Afghanistan), geographic filtering/state, user GeoJSON import and all four geographic chart families are unchanged. No new geometry was added; do not re-import the removed unfiltered layers.

## Distributed data

The [Natural Earth terms](https://www.naturalearthdata.com/about/terms-of-use/) put the vector data in the public domain. They allow commercial use, edits and redistribution without a fee or required attribution. The viewer credits Natural Earth voluntarily. Both files come from [natural-earth-vector v5.1.2](https://github.com/nvkelso/natural-earth-vector/releases/tag/v5.1.2), dated 13 May 2022 in the [release changelog](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/CHANGELOG). The catalog assigns versions to individual layers separately from the release tag.

| Layer | Exact upstream download | Upstream bytes | Local file | Local bytes | Gzip bytes |
|---|---|---:|---|---:|---:|
| [Admin 0 countries](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/), 1:110 million, catalog 5.1.1 | [ne_110m_admin_0_countries.geojson](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_admin_0_countries.geojson) | 838,726 | src/lib/geoWorld.json | 261,136 | 97,219 |
| [Physical land](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/), 1:110 million, catalog 4.0.0, no administrative level | [ne_110m_land.geojson](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_land.geojson) | 138,160 | src/lib/geoLand.json | 127,859 | 48,828 |
| [Populated places](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-populated-places/), 1:50 million, catalog 5.1.2, compacted lookup subset | [ne_50m_populated_places_simple.geojson](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_populated_places_simple.geojson) | 850,767 | src/lib/geoCityData.json | 138,190 | 38,380 (built lazy chunk) |

The 169-feature choropleth layer retains the original geometry of each included feature. Eight of 177 features were removed using ADM0_A3. India, Pakistan, China, Nepal, Bhutan, Myanmar, Bangladesh and Afghanistan are excluded to avoid shipping an unverified Indian political outline or shared land borders. Blank areas are outside coverage. This is a conservative product decision, not a claim that the guidelines require omitting these eight countries. The [Natural Earth dispute policy](https://www.naturalearthdata.com/about/disputed-boundaries-policy/) explains its default de facto viewpoint. Generalization omits small states and islands. Some entities have no standard ISO codes. The data should not be used for navigation or legal boundary determinations.

Country metadata retains ADMIN, ISO_A2_EH, ISO_A3_EH and selected alternative, formal, abbreviated and translated names. Matching ignores missing ISO placeholders. Physical land has 127 features stripped of upstream properties and given internal rendering identifiers. Its coastlines provide context for supplied coordinates globally, without drawing state or country borders. Neither file contains inferred travel routes or lookup coordinates. Production uses lazy same-origin Vite chunks. The upstream links are for provenance only.

### Offline city reference

`src/lib/geoCityData.json` is a compact derivative of Natural Earth `ne_50m_populated_places_simple` v5.1.2 (public domain, commercial use and redistribution allowed; no attribution required, credited voluntarily in the UI). It keeps 1,251 populated places with name, verified aliases, state/province, country, ISO country code and approximate city-center latitude/longitude. It is not a complete global gazetteer: smaller places, alternate names and some administrative spellings are absent. Coordinates are approximate city centers, not customer, transaction, street or building locations. The file is loaded on demand by `geoCityLookup.ts` in a separate 120.75 kB (38.38 kB gzip) Vite chunk, so it does not add to the initial application bundle. No dataset values are sent to any external geocoder; unresolved or ambiguous names are reported instead of guessed. Matching prefers verified aliases and uses inferred country/state context; ambiguous names without context are left ambiguous. India state boundaries remain blocked as described below.

### SHA-256

| Input or artifact | Digest |
|---|---|
| Countries input | `6866c877d39cba9c357620878839b336d569f8c662d3cfab4cb1dbe2d39c977f` |
| Land input | `9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9` |
| geoWorld.json | `0731d9c39da1e2ff221d695b72e99096d10b5b432ae3a8471949306cda1ca3b5` |
| geoLand.json | `d578645b15ecd9588ba30b2e96a0dc213ef4034f04702d2def19435370d4d85f` |
| Populated places input | `8e70756b39fae9bcdc1e332bfc510c024c5edd3a13203ffd20092ee37b61d978` |
| geoCityData.json | `f4cb3c823a3dae23bd773b989061a4879a9d1b136f3384adcba0b87d439b1b3e` |

## India decision

**Built-in political boundaries are blocked.** Clause xiii on page 5 of the [Department of Science and Technology guidelines of 15 February 2021](https://geospatial.dst.gov.in/Guidelines.aspx) identifies Survey of India data as the standard for political maps, including state and national boundaries. The [original guidelines](https://dst.gov.in/sites/default/files/Final%20Approved%20Guidelines%20on%20Geospatial%20Data.pdf#page=5) permit display and printing. Before distributing a built-in layer, establish documented rights to modify and redistribute the exact source geometry in a commercial web application and verify the output against the applicable official boundaries. No India state, district or city polygons have been added. No drill-down is represented as available.

### Candidates reviewed and excluded

- **Survey of India Administrative Boundary Database** covers states, union territories, districts and, for certain products, subdistricts. See the [official product page](https://onlinemaps.surveyofindia.gov.in/Digital_Products.aspx), [2025 catalog](https://www.surveyofindia.gov.in/UserFiles/files/Vector%20Data%20Catalog%202025%281%29.pdf#page=22) and [download FAQ](https://onlinemaps.surveyofindia.gov.in/FAQs.aspx). Free shapefile access was confirmed. No specific download package was acquired. An immutable download URL, publication date, exact version, byte size, commercial redistribution terms and attribution terms for a derived public GeoJSON copy remain unverified. Free access alone did not establish those rights.
- **geoBoundaries gbOpen India ADM1**. The [API metadata](https://www.geoboundaries.org/api/current/gbOpen/IND/ADM1/) identified IND-ADM1-93758946, 36 units, represented year 2011, build 6 November 2026 and DataMeet India community as source. The [exact candidate](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/IND/ADM1/geoBoundaries-IND-ADM1.geojson) reported 46,172,362 bytes by HEAD. No geometry was imported. Metadata specifies [CC BY 2.5 India](https://creativecommons.org/licenses/by/2.5/in/), permitting commercial adaptation and sharing with appropriate credit and license information. Preserve source notices, identify modifications and review [geoBoundaries release terms](https://www.geoboundaries.org/api.html) if reconsidered. The vintage and source do not establish current Survey of India alignment.
- Natural Earth country and state viewpoints are insufficient to verify Indian administrative compliance. No India-specific Natural Earth asset was adopted.

### User-provided boundaries

The Indian state alias option resolves names and subdivision codes only against features already supplied in an import. It cannot certify the file. Code references include the [ISO subdivision standard](https://www.iso.org/standard/72483.html), [current subdivision code list and change history](https://en.wikipedia.org/wiki/ISO_3166-2:IN) and the [India toponymic factfile](https://assets.publishing.service.gov.uk/media/6ab67e78997a4b2950ccef41/India_Toponymic_Factfile.pdf). Historical codes are accepted as explicit aliases. Users must establish authorization, accuracy, attribution and applicable display or publication requirements for their own files and exports.
