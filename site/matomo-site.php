<?php
/**
 * The test site of the pack, made through the analytics' own front doors only: its web installer (the forms a person
 * fills in), its HTTP API (users, access, goals, privacy) and its Tracking API (the requests its tracking code
 * sends). Run inside the web container: php matomo-site.php <command> <address>, with what the command reads on
 * stdin. Every input names the superuser that acts ("login", `administrator` when it names none) and its "password".
 *
 *   install   the installer's steps, that superuser, the first website ("email" of the superuser: <login>@example.com)
 *   accounts  "accounts": [{"login", "password", "access": "superuser|admin|write|view"}] (default: `editor` with write
 *             access to the test site, `viewer` with view access); an account there already gets its password back
 *   cancel    "logins": […]: those accounts deleted (they sign in no more; `accounts` makes them again)
 *   goals     the goal "Contact page" (a visit to contact.html)
 *   segments  the segment "Visits from a campaign", shared with every user
 *   visits    "days" (7): the same five visits on each of the last <days> days, before today
 *   counts    what the site holds, as JSON (a run must leave it as it found it)
 *   tidy      put back what a run may change: the privacy settings, the goals, websites and segments a stopped run
 *             left, and the visits a run made today (removed with the analytics' own GDPR tools)
 *
 * <address> is the site's own (https://site.ddev.site, or http://127.0.0.1:8080 on another runtime). Requests go to the
 * web server in the same container (http://127.0.0.1) with the site's host name and scheme, as the router sends them.
 */

$command = $argv[1] ?? '';
$address = $argv[2] ?? '';
// An address without a scheme is a host name served over HTTPS.
$address = preg_match('#^https?://#', $address) ? rtrim($address, '/') : 'https://' . $address;
$host = (string) parse_url($address, PHP_URL_HOST) . (parse_url($address, PHP_URL_PORT) ? ':' . parse_url($address, PHP_URL_PORT) : '');
$scheme = (string) parse_url($address, PHP_URL_SCHEME);
$commands = ['install', 'accounts', 'cancel', 'goals', 'segments', 'visits', 'counts', 'tidy'];
if ($host === '' || !in_array($command, $commands, true)) {
    fwrite(STDERR, "Usage: php matomo-site.php " . implode('|', $commands) . " <address> < input.json\n");
    exit(2);
}
$input = json_decode(stream_get_contents(STDIN) ?: '{}', true) ?: [];
$password = (string) ($input['password'] ?? '');

const SITE_ID = 1;
const SITE_NAME = 'Webship test site';
define('SUPERUSER', preg_match('/^[A-Za-z0-9_.@-]+$/', (string) ($input['login'] ?? '')) ? $input['login'] : 'administrator');
define('SCHEME', $scheme);

/** One HTTP request to the site; the cookie jar keeps the installer's session. */
function request(string $host, string $path, ?array $post = null, ?string $jar = null): array
{
    $ch = curl_init('http://127.0.0.1' . $path);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Host: ' . $host, 'X-Forwarded-Proto: ' . SCHEME],
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_TIMEOUT => 300,
    ]);
    if ($jar !== null) {
        curl_setopt($ch, CURLOPT_COOKIEJAR, $jar);
        curl_setopt($ch, CURLOPT_COOKIEFILE, $jar);
    }
    if ($post !== null) {
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($post));
    }
    $body = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $location = curl_getinfo($ch, CURLINFO_REDIRECT_URL);
    curl_close($ch);
    if ($body === false) {
        throw new RuntimeException("No answer from the web server for $path.");
    }
    return ['status' => $status, 'body' => $body, 'location' => $location];
}

/** A call of the HTTP API; any error stops the build with the API's own message. */
function api(string $host, string $token, string $method, array $params = []): mixed
{
    $r = request($host, '/index.php', ['module' => 'API', 'method' => $method, 'format' => 'json', 'token_auth' => $token] + $params);
    $data = json_decode($r['body'], true);
    if (is_array($data) && ($data['result'] ?? '') === 'error') {
        throw new RuntimeException("$method: " . $data['message']);
    }
    return $data;
}

/** A token of the superuser for this run only (it expires within the hour). */
function token(string $host, string $password): string
{
    $r = request($host, '/index.php', ['module' => 'API', 'method' => 'UsersManager.createAppSpecificTokenAuth', 'format' => 'json',
        'userLogin' => SUPERUSER, 'passwordConfirmation' => $password, 'description' => 'Webship build', 'expireHours' => 1]);
    $data = json_decode($r['body'], true);
    if (empty($data['value'])) {
        throw new RuntimeException('No API token for ' . SUPERUSER . ': ' . ($data['message'] ?? 'no answer'));
    }
    return $data['value'];
}

/**
 * The installer's step: GET it, check it is the page expected, POST its form when there is one. Returns where the
 * installer sends the browser next (its redirect after a form), or '' for a page without a form.
 */
function step(string $host, string $jar, string $path, string $expect, ?array $form = null): string
{
    $action = preg_match('/action=([A-Za-z]+)/', $path, $m) ? $m[1] : $path;
    $r = request($host, $path, null, $jar);
    if (strpos($r['body'], $expect) === false) {
        throw new RuntimeException("The installer's step $action did not show \"$expect\" (HTTP {$r['status']}).");
    }
    if ($form !== null) {
        // QuickForm2 knows its form was sent by the hidden field it prints (_qf__<form id>).
        if (preg_match('/name="(_qf__[^"]+)"/', $r['body'], $m)) {
            $form[$m[1]] = '';
        }
        $r = request($host, $path, $form + ['submit' => 'Next'], $jar);
        if ($r['status'] !== 302 && preg_match('/<div class="[^"]*form-errors[^"]*"[^>]*>(.*?)<\/div>/s', $r['body'], $m)) {
            throw new RuntimeException("The installer's step $action refused the form: " . trim(strip_tags($m[1])));
        }
        if ($r['status'] !== 302) {
            throw new RuntimeException("The installer's step $action did not move on after its form (HTTP {$r['status']}).");
        }
        return (string) parse_url($r['location'], PHP_URL_PATH) . '?' . parse_url($r['location'], PHP_URL_QUERY);
    }
    return '';
}

try {
    switch ($command) {
        case 'install':
            $jar = tempnam(sys_get_temp_dir(), 'matomo-install-');
            $at = fn (string $action) => '/index.php?module=Installation&action=' . $action . (SCHEME === 'https' ? '&clientProtocol=https' : '');
            step($host, $jar, $at('welcome'), 'Welcome');
            step($host, $jar, $at('systemCheck'), 'System Check');
            $next = step($host, $jar, $at('databaseSetup'), 'Database Setup', ['host' => 'db', 'username' => 'db',
                'password' => 'db', 'dbname' => 'db', 'tables_prefix' => 'matomo_', 'adapter' => 'PDO\\MYSQL', 'schema' => 'Mysql']);
            step($host, $jar, $next, 'Tables created');
            // The newsletter boxes stay unticked: nothing is sent to a vendor.
            $next = step($host, $jar, $at('setupSuperUser'), 'Superuser', ['login' => SUPERUSER, 'password' => $password,
                'password_bis' => $password, 'email' => (string) ($input['email'] ?? SUPERUSER . '@example.com')]);
            $next = step($host, $jar, $next, 'Set up a Website', ['siteName' => SITE_NAME, 'url' => $address,
                'timezone' => 'UTC', 'ecommerce' => '0']);
            step($host, $jar, $next, 'Tracking code for');
            // GeoIP is not set up (it would download a database); IP anonymisation stays as the installer offers it.
            step($host, $jar, str_replace('action=trackingCode', 'action=finished', $next), 'Congratulations', ['anonymise_ip' => '1']);
            unlink($jar);
            $r = request($host, '/index.php');
            if (strpos($r['body'], 'login_form') === false) {
                throw new RuntimeException('After the installer, the sign-in page did not show.');
            }
            echo "Installed: " . SUPERUSER . " and the website \"" . SITE_NAME . "\".\n";
            break;

        case 'accounts':
            $token = token($host, $password);
            $have = array_column(api($host, $token, 'UsersManager.getUsers'), 'login');
            $accounts = $input['accounts'] ?? [['login' => 'editor', 'access' => 'write'], ['login' => 'viewer', 'access' => 'view']];
            foreach ($accounts as $a) {
                $login = (string) $a['login'];
                $secret = (string) ($a['password'] ?? $password);
                $access = (string) ($a['access'] ?? 'view');
                if (!in_array($access, ['superuser', 'admin', 'write', 'view'], true)) {
                    throw new RuntimeException("The account $login asks for the access \"$access\": superuser, admin, write or view.");
                }
                if (!in_array($login, $have, true)) {
                    api($host, $token, 'UsersManager.addUser', ['userLogin' => $login, 'password' => $secret,
                        'email' => (string) ($a['email'] ?? $login . '@example.com'), 'passwordConfirmation' => $password]);
                } elseif ($login !== SUPERUSER) {
                    // Its password back, as the build gives it.
                    api($host, $token, 'UsersManager.updateUser', ['userLogin' => $login, 'password' => $secret, 'passwordConfirmation' => $password]);
                }
                if ($access === 'superuser') {
                    api($host, $token, 'UsersManager.setSuperUserAccess', ['userLogin' => $login, 'hasSuperUserAccess' => 1, 'passwordConfirmation' => $password]);
                } else {
                    api($host, $token, 'UsersManager.setUserAccess', ['userLogin' => $login, 'access' => $access,
                        'idSites' => SITE_ID, 'passwordConfirmation' => $password]);
                }
                echo "$login: " . ($access === 'superuser' ? 'superuser access' : "$access access to the test site") . "\n";
            }
            break;

        case 'cancel':
            $token = token($host, $password);
            $have = array_column(api($host, $token, 'UsersManager.getUsers'), 'login');
            foreach ((array) ($input['logins'] ?? []) as $login) {
                if ($login === SUPERUSER) {
                    throw new RuntimeException("The superuser that acts ($login) is not cancelled.");
                }
                if (in_array($login, $have, true)) {
                    api($host, $token, 'UsersManager.deleteUser', ['userLogin' => $login, 'passwordConfirmation' => $password]);
                    echo "$login: deleted\n";
                }
            }
            break;

        case 'goals':
            $token = token($host, $password);
            $names = array_column(api($host, $token, 'Goals.getGoals', ['idSite' => SITE_ID]) ?: [], 'name');
            if (!in_array('Contact page', $names, true)) {
                api($host, $token, 'Goals.addGoal', ['idSite' => SITE_ID, 'name' => 'Contact page', 'matchAttribute' => 'url',
                    'pattern' => 'contact.html', 'patternType' => 'contains', 'description' => 'A visit to the contact page']);
            }
            echo "Goal: Contact page\n";
            break;

        case 'segments':
            $token = token($host, $password);
            $names = array_column(api($host, $token, 'SegmentEditor.getAll', ['idSite' => SITE_ID]) ?: [], 'name');
            if (!in_array('Visits from a campaign', $names, true)) {
                // Shared with every user, for the test site, processed on demand (the site archives from the browser too).
                api($host, $token, 'SegmentEditor.add', ['name' => 'Visits from a campaign', 'definition' => 'referrerType==campaign',
                    'idSite' => SITE_ID, 'autoArchive' => 0, 'enabledAllUsers' => 1]);
            }
            echo "Segment: Visits from a campaign\n";
            break;

        case 'visits':
            // The same five visits on each day, at fixed hours (UTC): reports of a day read the same on every build.
            $token = token($host, $password);
            $days = max(1, (int) ($input['days'] ?? 7));
            $base = $address . '/webship-test/';
            $firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
            $chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
            $phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
            $visits = [
                // [hour, browser, language, referrer, pages]
                [8, $firefox, 'en-us', '', ['index.html', 'products.html']],
                [10, $chrome, 'de-de', 'https://search.example.com/search?q=web+analytics', ['index.html', 'contact.html']],
                [12, $phone, 'fr-fr', 'https://blog.example.org/a-post', ['products.html']],
                [14, $chrome, 'en-gb', '', ['index.html?mtm_campaign=webship-newsletter&mtm_source=newsletter', 'search.html?q=analytics', 'contact.html']],
                [16, $firefox, 'es-es', '', ['index.html']],
            ];
            $requests = [];
            for ($d = $days; $d >= 1; $d--) {
                $day = gmdate('Y-m-d', time() - $d * 86400);
                foreach ($visits as $i => [$hour, $ua, $lang, $ref, $pages]) {
                    $visitor = substr(md5("webship-$day-$i"), 0, 16);
                    foreach ($pages as $p => $page) {
                        $q = ['idsite' => SITE_ID, 'rec' => 1, 'apiv' => 1, '_id' => $visitor, 'cid' => $visitor,
                            'url' => $base . $page, 'action_name' => ucfirst(strtok(basename($page), '.')) . ' - ' . SITE_NAME,
                            'ua' => $ua, 'lang' => $lang, 'res' => $ua === $phone ? '390x844' : '1920x1080',
                            'cdt' => sprintf('%s %02d:%02d:00', $day, $hour, $p * 2)];
                        if ($p === 0 && $ref !== '') {
                            $q['urlref'] = $ref;
                        }
                        $requests[] = '?' . http_build_query($q);
                    }
                }
            }
            $ch = curl_init('http://127.0.0.1/matomo.php');
            curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_TIMEOUT => 300,
                CURLOPT_HTTPHEADER => ['Host: ' . $host, 'Content-Type: application/json'],
                CURLOPT_POSTFIELDS => json_encode(['requests' => $requests, 'token_auth' => $token])]);
            $answer = json_decode((string) curl_exec($ch), true);
            curl_close($ch);
            if (($answer['status'] ?? '') !== 'success' || ($answer['invalid'] ?? 1) !== 0) {
                throw new RuntimeException('The Tracking API refused the visits: ' . json_encode($answer));
            }
            echo count($visits) * $days . " visits (" . $answer['tracked'] . " page views) on the last $days days\n";
            break;

        case 'counts':
            $token = token($host, $password);
            $users = api($host, $token, 'UsersManager.getUsers');
            $goals = api($host, $token, 'Goals.getGoals', ['idSite' => SITE_ID]) ?: [];
            $sites = api($host, $token, 'SitesManager.getAllSitesId');
            $segments = api($host, $token, 'SegmentEditor.getAll', ['idSite' => SITE_ID]) ?: [];
            // The raw visits of today (an archive of today may still count visits the tidy removed).
            $found = api($host, $token, 'PrivacyManager.findDataSubjects', ['idSite' => SITE_ID, 'segment' => 'visitCount>=1']) ?: [];
            $today = count(array_filter($found, fn ($v) => str_starts_with((string) ($v['lastActionDateTime'] ?? ''), gmdate('Y-m-d'))));
            $privacy = api($host, $token, 'PrivacyManager.getAnonymisationSettings');
            $privacy = array_filter($privacy['settings'] ?? $privacy, 'is_scalar');
            ksort($privacy);
            echo json_encode(['users' => count($users), 'goals' => count($goals), 'websites' => count($sites),
                'segments' => count($segments), 'visits_today' => $today, 'privacy' => $privacy]) . "\n";
            break;

        case 'tidy':
            $token = token($host, $password);
            api($host, $token, 'PrivacyManager.setAnonymizeIpSettings', ['anonymizeIPEnable' => 1, 'ipAddressMaskLength' => 2,
                'useAnonymizedIpForVisitEnrichment' => 0, 'passwordConfirmation' => $password]);
            echo "Privacy settings as built.\n";
            // What a stopped run may have left: goals, websites and segments that are not the build's.
            foreach (api($host, $token, 'Goals.getGoals', ['idSite' => SITE_ID]) ?: [] as $goal) {
                if ($goal['name'] !== 'Contact page') {
                    api($host, $token, 'Goals.deleteGoal', ['idSite' => SITE_ID, 'idGoal' => $goal['idgoal']]);
                    echo "Goal removed: {$goal['name']}\n";
                }
            }
            foreach (api($host, $token, 'SitesManager.getAllSites') ?: [] as $site) {
                if ((int) $site['idsite'] !== SITE_ID) {
                    api($host, $token, 'SitesManager.deleteSite', ['idSite' => $site['idsite'], 'passwordConfirmation' => $password]);
                    echo "Website removed: {$site['name']}\n";
                }
            }
            foreach (api($host, $token, 'SegmentEditor.getAll', ['idSite' => SITE_ID]) ?: [] as $segment) {
                if ($segment['name'] !== 'Visits from a campaign') {
                    api($host, $token, 'SegmentEditor.delete', ['idSegment' => $segment['idsegment']]);
                    echo "Segment removed: {$segment['name']}\n";
                }
            }
            // The visits of today are a run's (the build's are on the days before): found and removed with the GDPR tools.
            $found = api($host, $token, 'PrivacyManager.findDataSubjects', ['idSite' => SITE_ID, 'segment' => 'visitCount>=1']) ?: [];
            $mine = array_values(array_filter($found, fn ($v) => str_starts_with((string) ($v['lastActionDateTime'] ?? ''), gmdate('Y-m-d'))));
            if ($mine) {
                $visits = [];
                foreach ($mine as $i => $v) {
                    $visits["visits[$i][idsite]"] = $v['idSite'];
                    $visits["visits[$i][idvisit]"] = $v['idVisit'];
                }
                api($host, $token, 'PrivacyManager.deleteDataSubjects', $visits);
            }
            echo count($mine) . " visits of today removed.\n";
            break;
    }
} catch (Throwable $e) {
    fwrite(STDERR, $e->getMessage() . "\n");
    exit(1);
}
