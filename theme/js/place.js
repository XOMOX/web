/* Ort und Gesamtpreis (US #356): PLZ oder Ort eingeben, sofort Anreise und Gesamtpreis sehen.
   - Texte und Beträge kommen fertig aus <script id="pl-data"> (pelicanconf.py). Hier steht kein Preis.
   - Die Ortsliste (places/places.json) kommt vom eigenen Server und erst, wenn das Feld benutzt wird. Die Eingabe
     bleibt im Browser; sie steht in keiner Anfrage.
   - Schnittstelle für die Buchungsseite (US #357): window.xomoxPlace.value() und das Ereignis „xomox:place“ an #pl
     (steigt auf, detail = derselbe Wert). Aufbau: README → Ort und Gesamtpreis. */
(function () {
    'use strict';

    var root = document.getElementById('pl');
    var dataEl = document.getElementById('pl-data');
    if (!root || !dataEl) return;
    var D = JSON.parse(dataEl.textContent);
    var T = D.text;
    var input = document.getElementById('pl-input');
    var list = document.getElementById('pl-list');
    var resultEl = document.getElementById('pl-result');
    var statusEl = document.getElementById('pl-status');
    var MAX = 8;             // Vorschläge; bei voller PLZ alle
    var ANNOUNCE_MS = 700;   // sonst sagt der Screenreader beim Tippen von „Berneck“ schon Bern an
    var LOAD_MS = 10000;     // danach gilt der Ort als ungeklärt, statt die Buchung aufzuhalten
    var CANTON = /^(ag|ai|ar|be|bl|bs|fr|ge|gl|gr|ju|lu|ne|nw|ow|sg|sh|so|sz|tg|ti|ur|vd|vs|zg|zh|fl)$/;

    var towns = null;        // [{name, canton, minutes, late, zips, full, base, alias}]
    var loading = null, failed = false;
    var chosen = null;       // aus der Liste gewählt, gilt bis zur nächsten Eingabe
    var left = false;        // Feld verlassen: jetzt gilt, was dasteht
    var options = [], active = -1;
    var current = null, lastEvent = '', announceTimer = null;
    var ABROAD = D.abroad.reduce(function (all, name) { return all.concat(keys(name)); }, []);

    // ---------- Liste ----------
    function plain(text) {
        return text.toLowerCase().replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, ' ').trim()
            .replace(/\b(sankt|saint|sainte|ste)\b/g, 'st').replace(/\bbei\b/g, 'b');
    }

    function keys(text) {  // „Zürich“ → zurich, zuerich
        var a = plain(text);
        var b = plain(text.toLowerCase().normalize('NFC').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'));
        return a === b ? [a] : [a, b];
    }

    function baseKeys(name) {  // ohne Klammer, Nummer und Kanton; „Biel/Bienne“ auch einzeln
        var short = name.replace(/\(.*?\)/g, ' ').trim().split(/\s+/);
        while (short.length > 1 && (/^\d+$/.test(short[short.length - 1]) || CANTON.test(short[short.length - 1].toLowerCase()) &&
               /^[A-Z]{2}$/.test(short[short.length - 1]))) short.pop();
        short = short.join(' ');
        return short.split('/').concat(short).reduce(function (all, part) { return all.concat(keys(part)); }, []);
    }

    function build(data) {
        var byKey = {}, all = [];
        data.places.forEach(function (row) {
            var key = row[1] + '|' + row[2];
            if (!byKey[key]) {
                byKey[key] = {
                    name: row[1], canton: row[2], minutes: row[3], late: row[4] === 1, zips: [], full: keys(row[1]), base: baseKeys(row[1]),
                    alias: (Object.prototype.hasOwnProperty.call(D.aliases, row[1]) ? D.aliases[row[1]] : [])
                        .reduce(function (k, a) { return k.concat(keys(a)); }, [])
                };
                all.push(byKey[key]);
            }
            byKey[key].zips.push(row[0]);
        });
        return all;
    }

    function load() {
        if (towns || loading) return;
        failed = false;
        var stop = new AbortController();
        var timer = window.setTimeout(function () { stop.abort(); }, LOAD_MS);
        loading = fetch(root.getAttribute('data-places'), { signal: stop.signal }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        }).then(function (data) { towns = build(data); }).catch(function () { failed = true; }).then(function () {
            window.clearTimeout(timer);
            loading = null;
            update();  // mit dem, was inzwischen dasteht
        });
    }

    // ---------- Suche ----------
    function parse(raw) {
        var text = raw.trim().replace(/^(ch|fl|li)\s*-?\s*(?=\d)/i, '')
            .replace(/[\s,]+(schweiz|suisse|svizzera|switzerland|ch)$/i, '');
        var m = /^(\d+)\s*(.*)$/.exec(text);
        if (m) return { digits: m[1], name: plain(m[2]) };
        m = /^(.*\S)\s(\d{4})$/.exec(text);  // „Zürich 8001“
        return m ? { digits: m[2], name: plain(m[1]) } : { digits: '', name: plain(text) };
    }

    function unfinished(word) {  // noch beim Tippen: „Lugano T“, „Zürich 80“, „Zürich, Schw“
        return /^(\d{1,3}|[a-z])$/.test(word) || word.length > 1 && ['schweiz', 'suisse', 'svizzera', 'switzerland']
            .some(function (land) { return land.indexOf(word) === 0; });
    }

    function has(list, value) { return list.indexOf(value) !== -1; }

    function find(raw) {
        // hit = eindeutiger Ort, same = mehrere gleichwertige, list = Vorschläge
        var q = parse(raw), none = { hit: null, same: [], list: [], zip: '' };
        if (q.digits.length > 4 || q.digits && q.digits.length < 4 && q.name) return none;
        if (q.digits && !q.name) {
            var full = q.digits.length === 4, main = D.generalZips[q.digits];
            var found = towns.filter(function (t) {
                return main ? t.name === main : t.zips.some(function (z) { return z.indexOf(q.digits) === 0; });
            });
            return {
                hit: full && found.length === 1 ? found[0] : null, same: full && found.length > 1 ? found : [],
                list: full ? found : found.slice(0, MAX), zip: full && !main ? q.digits : ''
            };
        }
        if (!q.name) return none;
        var pool = q.digits ? towns.filter(function (t) { return has(t.zips, q.digits); }) : towns;
        var zip = pool.length ? q.digits : '';
        if (!pool.length) {  // „8000 Zürich“, „3001 Bern“: Sammel-PLZ fehlen im Verzeichnis, die ersten zwei Ziffern passen
            pool = towns.filter(function (t) {
                return t.zips.some(function (z) { return z.slice(0, 2) === q.digits.slice(0, 2); });
            });
        }
        var res = byName(pool, q.name, !!q.digits);
        var words = q.name.split(' '), last = words[words.length - 1], rest = words.slice(0, -1).join(' ');
        if (!res.list.length && rest && CANTON.test(last)) {  // „Lugano TI“
            res = byName(pool.filter(function (t) { return t.canton.toLowerCase() === last; }), rest, true);
        } else if (!res.list.length && rest && !left && unfinished(last)) {
            res = { hit: null, same: [], list: byName(pool, rest, true).list };
        }
        // „LU“ ist eher der Kanton als Lü, „Lindau“ vielleicht das am Bodensee
        if (res.hit && !q.digits && (CANTON.test(raw.trim().toLowerCase()) || has(ABROAD, q.name))) {
            res = { hit: null, same: [res.hit], list: res.list };
        }
        res.zip = zip;
        return res;
    }

    function byName(pool, name, sure) {
        // sure = PLZ oder Kanton schränkt schon ein
        var groups = [[], [], [], [], []];
        pool.forEach(function (t) {
            var all = t.full.concat(t.base);
            if (has(t.full, name)) groups[0].push(t);
            else if (has(t.base, name)) groups[1].push(t);
            else if (has(t.alias, name)) groups[2].push(t);
            else if (name.length < 2 && !sure) return;
            else if (all.some(function (k) { return k.indexOf(name) === 0; })) groups[3].push(t);
            else if (all.some(function (k) { return k.indexOf(' ' + name) !== -1; }) ||
                     t.alias.some(function (k) { return k.indexOf(name) === 0; })) groups[4].push(t);
        });
        // „Bern“ meint Bern, auch wenn es weitere Orte gibt, die so anfangen; „Buchs“ gibt es dreimal.
        var exact = groups[0].length ? groups[0] : groups[1];
        var hit = exact.length === 1 ? exact[0] : null;
        // Nur ohne Klammerzusatz gleich, „Turin“ und „Turin (Salins)“, oder auch ein fremder Name: lieber fragen
        if (hit && !groups[0].length && !sure && (groups[2].length || hit.name.indexOf('(') !== -1)) hit = null;
        var same = hit ? [] : groups[0].concat(groups[1], groups[2]);
        // Feld verlassen mit „Davos“ oder „Küssnacht“: Davos Platz, Davos Dorf …
        if (!hit && !same.length && left) {
            same = groups[3].filter(function (t) {
                return t.full.some(function (k) { return k.indexOf(name + ' ') === 0; });
            });
        }
        return { hit: hit, same: same, list: [].concat.apply([], groups).slice(0, Math.max(MAX, same.length)), zip: '' };
    }

    // ---------- Ergebnis ----------
    function result(state, town, zip) {
        var known = state === 'included' || state === 'extra';
        var typed = input.value.trim();
        var code = town ? zip || (town.zips.length === 1 ? town.zips[0] : '') : '';
        var surcharge = state === 'included' ? 0 : state === 'extra' ? D.surcharge : null;
        var ready = known || state === 'unknown';
        // Unter 2 Stunden, aber morgens nicht rechtzeitig da: Zuschlag mit Begründung
        var text = state === 'extra' && town.minutes <= D.limit ? T.late : T[state];
        var value = {
            state: state, ready: ready, name: town ? town.name : ready ? typed : '', zip: code,
            canton: town ? town.canton : null, minutes: town ? town.minutes : null,
            surcharge: surcharge, base: D.base, total: known ? D.base + surcharge : null,
            text: ready || state === 'choose' ? text : '', request: null
        };
        if (ready) {
            // Felder der Paket-Anfrage (US #355); bei offenem Preis der Grundpreis ohne Minuten
            var req = {
                place: town ? (code ? code + ' ' : '') + town.name : typed,
                price_cents: (known ? value.total : D.base) * 100, currency: 'CHF'
            };
            if (town && town.canton !== 'FL') req.region = 'CH-' + town.canton;
            if (value.minutes !== null) req.train_minutes = value.minutes;  // 0 ist gültig: Zürich
            value.request = req;
        }
        return value;
    }

    function evaluate() {
        var raw = input.value.trim();
        if (!raw) return { value: result('empty'), list: [] };
        if (failed) return { value: result('unknown'), list: [] };
        if (!towns) return { value: result('typing'), list: [] };
        var found = chosen ? { hit: chosen.town, same: [], list: [], zip: chosen.zip } : find(raw);
        if (found.hit) {
            var m = found.hit.minutes;
            var state = m === null ? 'unknown' : m <= D.limit && !found.hit.late ? 'included' : 'extra';
            // Eindeutig: weitere Vorschläge nur, wenn es andere gibt
            var others = found.list.length > 1 ? found.list : [];
            return { value: result(state, found.hit, found.zip), list: others };
        }
        if (found.same.length) return { value: result('choose'), list: found.list };
        if (left || !found.list.length && raw.length >= 3) return { value: result('unknown'), list: [] };
        return { value: result('typing'), list: found.list };
    }

    // ---------- Anzeige ----------
    function update() {
        var res = evaluate();
        current = res.value;
        showResult();
        showList(document.activeElement === input && !left && !chosen ? res.list : [], parse(input.value).digits);
        announce();
        var detail = JSON.stringify(current);
        if (detail !== lastEvent) {
            lastEvent = detail;
            root.dispatchEvent(new CustomEvent('xomox:place', { bubbles: true, detail: JSON.parse(detail) }));
        }
    }

    function showResult() {
        resultEl.textContent = '';
        resultEl.hidden = !current.text;
        if (!current.text) return;
        if (current.canton) {
            var strong = document.createElement('strong');
            strong.textContent = label();
            resultEl.appendChild(strong);
        }
        resultEl.appendChild(document.createTextNode(current.text));
    }

    function label() {
        var town = (current.zip ? current.zip + ' ' : '') + current.name;
        return new RegExp('\\b' + current.canton + '$').test(town) ? town : town + ' (' + current.canton + ')';
    }

    function showList(towns, digits) {
        mark(-1);  // sonst meldet der Screenreader beim Weitertippen eine Zeile, die nicht mehr markiert ist
        options = towns;
        list.textContent = '';
        towns.forEach(function (t, i) {
            var li = document.createElement('li');
            li.id = 'pl-opt-' + i;
            li.setAttribute('role', 'option');
            li.setAttribute('aria-selected', 'false');
            var name = document.createElement('span');
            var code = zipFor(t, digits);
            name.textContent = (code ? code + ' ' : '') + t.name;
            var canton = document.createElement('span');
            canton.className = 'pl-canton';
            canton.textContent = t.canton;
            li.appendChild(name);
            li.appendChild(document.createTextNode(' '));
            li.appendChild(canton);
            li.addEventListener('click', function () { choose(i); });
            list.appendChild(li);
        });
        openList(towns.length > 0);
    }

    function zipFor(town, digits) {
        if (town.zips.length === 1) return town.zips[0];
        return digits.length === 4 && has(town.zips, digits) ? digits : '';
    }

    function openList(open) {
        list.hidden = !open;
        input.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (!open) mark(-1);
    }

    function mark(i) {
        var items = list.children;
        if (items[active]) items[active].setAttribute('aria-selected', 'false');
        active = i;
        if (items[i]) {
            items[i].setAttribute('aria-selected', 'true');
            input.setAttribute('aria-activedescendant', items[i].id);
            items[i].scrollIntoView({ block: 'nearest' });
        } else {
            input.removeAttribute('aria-activedescendant');
        }
    }

    function choose(i) {
        var town = options[i], zip = zipFor(town, parse(input.value).digits);
        input.value = (zip ? zip + ' ' : '') + town.name;
        chosen = { town: town, zip: zip };
        update();
    }

    function announce() {
        window.clearTimeout(announceTimer);
        if (left && current.state === 'choose' && statusEl.textContent.indexOf(current.text) === 0) return;  // schon gesagt
        var n = options.length, count = n === 1 ? T.count_one : n ? T.count.replace('{n}', n) : '';
        // Ort immer mit ansagen: sonst bliebe der Text bei zwei unbekannten Orten gleich und damit stumm
        var town = current.canton ? label() + ': ' : current.state === 'unknown' ? current.name + ': ' : '';
        var text = !current.text ? count : town + current.text +
            (current.state === 'choose' && count ? ' ' + count : '');
        announceTimer = window.setTimeout(function () {
            if (statusEl.textContent !== text) statusEl.textContent = text;
        }, ANNOUNCE_MS);
    }

    // ---------- Bedienung ----------
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', 'pl-list');
    input.setAttribute('aria-expanded', 'false');

    function reopen() {  // auf dem Handy gibt es keine Pfeiltasten
        left = false;
        load();
        update();
    }
    input.addEventListener('focus', reopen);
    input.addEventListener('click', function () { if (list.hidden) reopen(); });
    input.addEventListener('input', function () {
        chosen = null;
        left = false;
        load();
        update();
    });
    input.addEventListener('blur', function () {
        left = true;
        update();
    });
    // Sonst verliert das Feld den Fokus und die Liste schliesst, bevor der Klick ankommt
    list.addEventListener('mousedown', function (e) { e.preventDefault(); });
    input.addEventListener('keydown', function (e) {
        if (e.isComposing) return;
        var n = options.length;
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey) {
            if (list.hidden && !n) {  // nach dem Verlassen oder Esc wieder öffnen
                left = false;
                update();
                n = options.length;
            }
            if (!n) return;
            e.preventDefault();
            if (list.hidden) openList(true);
            var step = e.key === 'ArrowDown' ? 1 : -1;
            mark(active === -1 ? (step === 1 ? 0 : n - 1) : (active + step + n) % n);
        } else if (e.key === 'Enter' && !list.hidden && active !== -1) {
            e.preventDefault();  // ohne aktive Zeile sendet Enter das Formular wie gewohnt
            choose(active);
        } else if (e.key === 'Escape' && !list.hidden) {
            e.preventDefault();
            openList(false);
        }
    });

    window.xomoxPlace = { value: function () { return JSON.parse(JSON.stringify(current)); } };
    update();
    if (input.value) load();  // Browser füllt das Feld beim Zurückgehen wieder aus
})();
