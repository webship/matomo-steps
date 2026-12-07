#!/usr/bin/env bash
# Build the test site of this pack in a DDEV project, as the Webship Workspace's Matomo plugin builds one: the web
# analytics at the release pinned below (its zip checked against the digest of the release), on a php project (Apache,
# PHP 8.4) and MariaDB 11.4, installed by its own web installer (the forms a person fills in, sent from inside the web
# container), set to work offline; then the accounts of the suite, the goal and the segment the features read, the test
# pages that carry the tracking code, the same five visits on each of the last seven days (the Tracking API), and the
# reports archived. It is what CI runs; on a machine with Docker and DDEV it makes the same site.
#
#   SITE_DIR=<folder>   where the project goes (default: ../matomo-site beside the pack)
#   COUNTS_ONLY=1       build nothing: print what the site holds, one count a line (a run must leave them as it found them)
#   TIDY_ONLY=1         build nothing: put back what a run may change (the privacy settings, today's visits, an address
#                       blocked after refused sign-ins)
#
# The site answers at https://matomosteps.ddev.site (the test pages at /webship-test/), the address cucumber.js opens
# by default.
set -euo pipefail

PACK="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_DIR="${SITE_DIR:-${PACK}/../matomo-site}"
NAME=matomosteps
HOST="${NAME}.ddev.site"
URL="https://${HOST}"
RELEASE=6.0.0
SHA256=f3ce55a493a2526acfa53211d99ac5539eeec0ec52188f7940ebc5377dadf19a
FILES=files
PASSWORD='dD.123123ddd'

# The site script in the web container; what is piped in reaches it.
site() {
  ( cd "${SITE_DIR}" && ddev exec "php /var/www/html/${FILES}/matomo-site.php $1 ${URL}" )
}
answers() {
  python3 -c 'import json, sys; print(json.dumps({"password": sys.argv[1], "days": 7}))' "${PASSWORD}"
}

if [ "${COUNTS_ONLY:-}" = 1 ] ; then
  answers | site counts | tr -d '\r' | grep '^{' | python3 -c 'import json, sys
d = json.load(sys.stdin)
for k, v in sorted(d.items()):
    if isinstance(v, dict):
        for kk, vv in sorted(v.items()): print("%s.%s: %s" % (k, kk, vv))
    else: print("%s: %s" % (k, v))'
  exit 0
fi
if [ "${TIDY_ONLY:-}" = 1 ] ; then
  answers | site tidy
  # The addresses the analytics blocked after refused sign-ins (each run refuses one on purpose).
  ( cd "${SITE_DIR}" && ddev exec "cd /var/www/html/web && ./console login:unblock-blocked-ips" < /dev/null > /dev/null )
  exit 0
fi

mkdir -p "${SITE_DIR}/${FILES}" "${SITE_DIR}/web" "${SITE_DIR}/.ddev"
SITE_DIR="$(cd "${SITE_DIR}" && pwd)"
cd "${SITE_DIR}"

echo "Fetching the web analytics ${RELEASE}."
for i in 1 2 3 4 5 ; do
  curl -fsSL --retry 3 -o "${FILES}/release.zip" "https://github.com/matomo-org/matomo/releases/download/${RELEASE}/matomo-${RELEASE}.zip" && break
  [ "${i}" = 5 ] && exit 1 ; sleep 5
done
echo "${SHA256}  ${FILES}/release.zip" | sha256sum -c --quiet -
rm -rf release && mkdir release && ( cd release && unzip -q "../${FILES}/release.zip" ) && rm -rf web && mv release/matomo web && rm -rf release "${FILES}/release.zip"

ddev config --project-type=php --project-name="${NAME}" --docroot=web --php-version=8.4 --webserver-type=apache-fpm --database=mariadb:11.4 < /dev/null
cp "${PACK}/site/matomo-site.php" "${FILES}/"
cp -R "${PACK}/site/webship-test" web/

echo "Starting the project."
ddev start -y < /dev/null

echo "Running the web analytics' own installer."
answers | site install
ddev exec "cd /var/www/html/web && ./console config:set --section=General --key=enable_internet_features --value=0" < /dev/null > /dev/null

echo "The accounts of the suite, the goal, the segment and the visits."
answers | site accounts
answers | site goals
answers | site segments
answers | site visits
ddev exec "cd /var/www/html/web && ./console core:archive --url=${URL}/" < /dev/null > /dev/null

echo "The site: ${URL}"
[ -n "${GITHUB_ENV:-}" ] && echo "LAUNCH_URL=${URL}" >> "${GITHUB_ENV}"
exit 0
