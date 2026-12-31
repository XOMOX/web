/* Lösungstag anfragen (US #357): in fünf Schritten Lösungstag, Briefing und Debriefing aussuchen, Angaben machen, senden.
   - Texte und fertige Preise kommen aus <script id="rq-text"> (pelicanconf.py: REQUEST_UI). Hier steht kein Betrag.
   - API (dashboard-project/app/booking_public.py): package-days, package-times, package-requests. Bis zum Absenden geht
     höchstens das Kantonskürzel an den Server, nie der Ort. Cookies und Browserspeicher werden nicht benutzt.
   - Alle Schritte bleiben im Dokument, nur `hidden` wechselt: So geht beim Zurückgehen nichts verloren.
   - Ohne Schlüssel oder Paket-Kennung und wenn der Server beim Laden nicht antwortet, bleibt der Weg per E-Mail.
   - #vorschau: ganzer Ablauf mit Beispielterminen, ohne Server. */
(function () {
    'use strict';

    function $(id) { return document.getElementById(id); }
    var T = JSON.parse($('rq-text').textContent);
    var root = $('rq');
    var fallback = $('rq-fallback');
    var EMAIL = fallback.getAttribute('data-email');
    var MAIL_MAX = 1900;             // ganzer mailto-Link; längere öffnen manche Mailprogramme nicht (wie check.js)
    var HANDOFF_MS = 10 * 60 * 1000;

    function fmt(text, values) {
        return text.replace(/\{(\w+)\}/g, function (all, name) { return name in values ? values[name] : all; });
    }
    function el(tag, attrs, text) {
        var node = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
        if (text !== undefined) node.textContent = text;
        return node;
    }
    function mailto(body) {
        return 'mailto:' + EMAIL + '?subject=' + encodeURIComponent(T.mail_subject) + (body ? '&body=' + encodeURIComponent(body) : '');
    }

    // Zeichen, die der Server ablehnt: unsichtbare Richtungs- und Breitenzeichen (stecken in Text aus Word und in
    // zusammengesetzten Emojis), halbe Zeichen und Steuerzeichen
    var INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;
    function clean(text, lines) {
        text = text.replace(INVISIBLE, '').replace(/\p{Surrogate}/gu, '').replace(/[\u2028\u2029]/g, '\n');
        text = lines ? text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')
            : text.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ');
        return text.trim();
    }

    // ---------- Antworten aus dem Vorab-Check ----------
    // check.js legt sie vor dem Wechsel hierher in sessionStorage; sie werden einmalig abgeholt. m = Kurzfassung für das
    // Formular, mail = fertiger E-Mail-Text (auf die Länge des Links gekürzt).
    var answers = '';
    (function () {
        try {
            var raw = window.sessionStorage.getItem('xomox-request-message');
            if (!raw) return;
            window.sessionStorage.removeItem('xomox-request-message');
            var h = JSON.parse(raw);
            // Nur eine frische Übergabe, nicht eine liegengebliebene (wie booking.js)
            if (!h || typeof h.m !== 'string' || typeof h.mail !== 'string' || !(Date.now() - h.t < HANDOFF_MS)) return;
            answers = clean(h.m, true).slice(0, 2000);
            $('rq-fallback-mail').href = mailto(h.mail);
            $('rq-fallback-note').hidden = false;
        } catch (e) { /* Speicher gesperrt oder unlesbar: ohne Vorbelegung */ }
    }());

    if (!root) return;  // ohne FEATURE_BOOKING gibt es nur den Weg per E-Mail

    var API = root.getAttribute('data-api') + root.getAttribute('data-key') + '/';
    var PACKAGE = root.getAttribute('data-package');
    var READY = !!root.getAttribute('data-key') && !!PACKAGE;
    var TZ = 'Europe/Zurich';
    var MONTHS_AHEAD = 6;            // so weit reicht der Kalenderabgleich des Servers
    var LOAD_MS = 10000, SEND_MS = 30000, PLACE_MS = 600;
    var STEPS = 5;
    var form = $('rq-form');
    var other = { before: 'after', after: 'before' };

    var st = {
        step: 1, reached: 1, review: false, month: '', day: null, region: '', plan: null,
        before: null, after: null,              // gewählte Zeit {start, end}
        open: { before: null, after: null },    // Tag, dessen Zeiten gerade offen sind
        lost: { before: '', after: '' },        // Grund, warum eine gewählte Zeit wegfiel
        times: null, sending: false, unsure: false, done: false, preview: false
    };
    var monthCache = {}, timesCache = {};

    // ---------- Datum in Schweizer Zeit ----------
    var ymd = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
    function today() {
        var p = {};
        ymd.formatToParts(new Date()).forEach(function (part) { p[part.type] = part.value; });
        return p.year + '-' + p.month + '-' + p.day;
    }
    function noon(day) { return new Date(day + 'T12:00:00Z'); }
    function addDays(day, n) {
        var d = noon(day);
        d.setUTCDate(d.getUTCDate() + n);
        return d.toISOString().slice(0, 10);
    }
    function weekday(day) { return (noon(day).getUTCDay() + 6) % 7; }  // Montag = 0
    function dayText(day, options) {
        return new Intl.DateTimeFormat(T.locale, Object.assign({ timeZone: 'UTC' }, options)).format(noon(day));
    }
    function longDay(day) { return dayText(day, { weekday: 'long', day: 'numeric', month: 'long' }); }
    function fullDay(day) { return dayText(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
    function monthOf(day) { return day.slice(0, 7); }
    function addMonths(month, n) {
        var m = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
        var no = m % 12 + 1;
        return Math.floor(m / 12) + '-' + (no < 10 ? '0' : '') + no;
    }
    function monthName(month) { return T.months[Number(month.slice(5, 7)) - 1]; }
    function hhmm(iso) { return iso.slice(11, 16); }  // Ortszeit steht in der Antwort der API
    function span(slot) { return fmt(T.clock, { t: hhmm(slot.start) + '–' + hhmm(slot.end) }); }
    function slotText(slot) { return fullDay(slot.start.slice(0, 10)) + ', ' + span(slot); }
    // Für die Anzeige: Die Uhrzeit bricht nicht auseinander
    function when(day, time) {
        var node = el('span', {}, fullDay(day) + ', ');
        node.append(el('span', { 'class': 'rq-time' }, time));
        return node;
    }
    function slotNode(slot) { return when(slot.start.slice(0, 10), span(slot)); }
    function mainSpan() {  // Beginn und Länge des Lösungstags stehen im Paket
        var start = st.plan.main.start, end = Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + st.plan.main.minutes;
        return fmt(T.clock, { t: start + '–' + clock(end) });
    }
    function clock(minutes) {
        var h = Math.floor(minutes / 60), m = minutes % 60;
        return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    }

    // ---------- API ----------
    // Immer {status, data}; status 0 = keine Antwort (Netz, Zeitlimit)
    function post(path, body, ms) {
        if (st.preview) return mock(path, body);
        var stop = new AbortController();
        var timer = window.setTimeout(function () { stop.abort(); }, ms);
        return fetch(API + path, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal
        }).then(function (res) {
            return res.json().then(function (data) { return { status: res.status, data: data || {} }; }, function (e) {
                if (res.ok || stop.signal.aborted) throw e;  // Erfolg ohne lesbare Antwort ist keiner
                return { status: res.status, data: {} };
            });
        }).catch(function () { return { status: 0, data: {} }; }).then(function (res) {
            window.clearTimeout(timer);
            return res;
        });
    }

    function withRegion(body, region) {
        if (region) body.region = region;
        return body;
    }

    function readPlan(p) {
        var parts = p && p.main && /^\d\d:\d\d$/.test(p.main.start) && Array.isArray(p.parts) ? p.parts : [];
        var before = parts.filter(function (x) { return x.when === 'before'; });
        var after = parts.filter(function (x) { return x.when === 'after'; });
        // Die Seite kennt genau ein Briefing und ein Debriefing – ein anders eingerichtetes Paket geht nur per E-Mail
        return parts.length === 2 && before.length === 1 && after.length === 1
            ? { main: p.main, before: before[0].part, after: after[0].part } : null;
    }

    // Freie Tage eines Monats für einen Kanton: {status, days}
    function loadDays(month, region, fresh) {
        var key = month + '|' + region;
        if (monthCache[key] && !fresh) return Promise.resolve(monthCache[key]);
        var first = month + '-01', last = addDays(addMonths(month, 1) + '-01', -1), now = today();
        return post('package-days', withRegion({ package: PACKAGE, from: first < now ? now : first, to: last }, region), LOAD_MS)
            .then(function (res) {
                if (res.status !== 200) return { status: res.status || 0, days: [] };
                var plan = readPlan(res.data.package);
                if (!plan || !Array.isArray(res.data.days)) return { status: 0, days: [] };
                st.plan = plan;
                monthCache[key] = { status: 200, days: res.data.days };
                return monthCache[key];
            });
    }

    // Freie Zeiten für Briefing und Debriefing zu einem Tag: {status, free, before: [...], after: [...]}
    function loadTimes(day, region) {
        var key = day + '|' + region;
        if (timesCache[key]) return Promise.resolve(timesCache[key]);
        return post('package-times', withRegion({ package: PACKAGE, date: day }, region), LOAD_MS).then(function (res) {
            if (res.status !== 200 || !Array.isArray(res.data.parts)) return { status: res.status === 200 ? 0 : res.status };
            var slots = function (no) {
                return res.data.parts.filter(function (p) { return p.part === no; })
                    .reduce(function (all, p) { return all.concat(p.slots); }, []);
            };
            var answer = { status: 200, free: !!res.data.main, before: slots(st.plan.before), after: slots(st.plan.after) };
            if (answer.free) timesCache[key] = answer;
            return answer;
        });
    }

    // ---------- Meldungen ----------
    function status(text) { $('rq-status').textContent = text; }
    // Text mit {email} als Link; mit eigener Auswahl im E-Mail-Text
    function mailNote(box, text, retry) {
        var p = el('p', { 'class': 'bk-notice bk-error' }), parts = text.split('{email}');
        p.append(parts[0]);
        if (parts.length > 1) p.append(el('a', { href: mailto(mailText()) }, EMAIL), parts[1]);
        box.replaceChildren(p);
        if (retry) {
            var again = el('button', { type: 'button', 'class': 'rq-link' }, T.retry);
            again.addEventListener('click', retry);
            p.append(' ', again);
        }
    }
    function note(box, text) {
        box.replaceChildren();
        if (text) box.append(el('p', { 'class': 'bk-notice bk-error' }, text));
    }
    function mailText() {
        var v = window.xomoxPlace.value();
        var lines = [
            T.day + ': ' + (st.day ? fullDay(st.day) : '') + (v.name ? ' ' + fmt(T.in_place, { place: v.name }) : ''),
            T.before + ': ' + (st.before ? slotText(st.before) : ''),
            T.after + ': ' + (st.after ? slotText(st.after) : '')
        ];
        // Vorhaben und Antworten mitnehmen, soweit sie in den Link passen; Array.from trennt kein Emoji
        var goal = value('goal'), chars = Array.from(goal), text = '';
        var fits = function (g) {
            text = fmt(T.mail_body, { choice: lines.join('\n'), goal: g });
            return mailto(text).length <= MAIL_MAX;
        };
        if (sendAnswers() && fits(goal + '\n\n' + answers) || fits(goal)) return text;
        for (var n = chars.length - 50; n > 0; n -= 50) if (fits(chars.slice(0, n).join('') + ' …')) return text;
        return fits('') ? text : '';
    }
    function showFallback() {
        root.hidden = true;
        fallback.hidden = false;
    }

    // ---------- Schritt 1: Kalender ----------
    var monthRun = 0;
    function showMonth(fresh) {
        var run = ++monthRun, month = st.month, now = monthOf(today());
        var box = $('rq-calendar');
        $('rq-month').textContent = monthName(month) + ' ' + month.slice(0, 4);
        $('rq-prev').disabled = month <= now;
        $('rq-next-month').disabled = month >= addMonths(now, MONTHS_AHEAD);
        box.setAttribute('aria-busy', 'true');
        box.classList.add('bk-loading');
        status(T.loading);
        return loadDays(month, st.region, fresh).then(function (res) {
            if (run !== monthRun) return null;
            box.removeAttribute('aria-busy');
            box.classList.remove('bk-loading');
            status('');
            if (res.status !== 200) {
                box.replaceChildren();
                mailNote($('rq-day-note'), T.err_load, function () {
                    note($('rq-day-note'), '');
                    showMonth(true);
                });
                return null;
            }
            drawMonth(res.days);
            return res.days;
        });
    }

    function drawMonth(days) {
        var box = $('rq-calendar'), month = st.month, n = 0;
        // Der Kalender wird auch neu gezeichnet, während jemand darin steht (anderer Kanton): Fokus auf dem Tag behalten
        var focused = document.activeElement && box.contains(document.activeElement)
            ? document.activeElement.getAttribute('data-day') : null;
        box.setAttribute('data-region', st.region);
        box.replaceChildren();
        T.weekdays.forEach(function (w) { box.append(el('span', { 'class': 'bk-cal-head', 'aria-hidden': 'true' }, w)); });
        var end = addMonths(month, 1) + '-01', day = month + '-01';
        while (weekday(day) > 4) day = addDays(day, 1);  // Samstag und Sonntag gibt es hier nicht
        for (var i = 0; i < weekday(day); i++) box.append(el('span', { 'class': 'bk-cal-blank', 'aria-hidden': 'true' }));
        for (; day < end; day = addDays(day, 1)) {
            if (weekday(day) > 4) continue;
            var no = String(Number(day.slice(8)));
            if (days.indexOf(day) < 0) {
                var cell = el('span', { 'class': 'bk-cal-day bk-is-none' });
                cell.append(el('span', { 'aria-hidden': 'true' }, no), el('span', { 'class': 'bk-sr' }, fmt(T.day_none, { day: longDay(day) })));
                box.append(cell);
                continue;
            }
            n++;
            var b = el('button', { type: 'button', 'class': 'bk-cal-day bk-is-free', 'data-day': day,
                'aria-pressed': String(day === st.day), 'aria-label': fmt(T.day_free, { day: longDay(day) }) });
            b.append(el('span', { 'class': 'bk-cal-num' }, no), el('span', { 'class': 'bk-cal-dot', 'aria-hidden': 'true' }));
            box.append(b);
        }
        if (focused) {
            var back = box.querySelector('[data-day="' + focused + '"]') || box.querySelector('button');
            if (back) back.focus({ preventScroll: true });
        }
        status(n ? fmt(n === 1 ? T.days_one : T.days_n, { n: n, month: monthName(month) }) : T.month_none);
        $('rq-month-none').hidden = n > 0;
    }

    // Einstieg: Monat mit dem ersten freien Tag suchen. Liefert den Status der letzten Antwort.
    function firstMonth() {
        var start = monthOf(today()), i = 0;
        function look() {
            return loadDays(addMonths(start, i), '').then(function (res) {
                if (res.status !== 200) return res.status;
                if (!res.days.length && i < MONTHS_AHEAD - 1) {
                    i++;
                    return look();
                }
                st.month = addMonths(start, res.days.length ? i : 0);
                if (!res.days.length) mailNote($('rq-day-note'), T.none_at_all);
                return 200;
            });
        }
        return look();
    }

    // Der gewählte Tag ist (für diesen Kanton) nicht frei. Der Server nennt keinen Grund: Ist er ohne Kanton noch frei,
    // liegt es am Ort, meist an einem Feiertag dort.
    function dropDay() {
        var day = st.day, canton = st.region.replace('CH-', '');
        st.day = null;
        st.month = monthOf(day);
        timesCache = {};
        renderSummary();
        return (canton ? loadDays(st.month, '', true) : Promise.resolve({ days: [] })).then(function (res) {
            var holiday = res.days.indexOf(day) >= 0;
            return showMonth(true).then(function (days) {
                if (days) note($('rq-day-note'), fmt(holiday ? T.day_holiday : T.day_gone, { day: fullDay(day), canton: canton }));
            });
        });
    }

    var placeTimer = null;
    function onPlace(e) {
        clearError($('pl-input'));
        renderSummary();
        window.clearTimeout(placeTimer);
        if (!e.detail.ready || st.done || root.hidden) return;
        // Leicht verzögert: „Bern“ ist schon ein Ort, gemeint ist vielleicht Berneck
        placeTimer = window.setTimeout(useRegion, PLACE_MS);
    }
    // Freie Tage für den Kanton des Ortes laden; der gewählte Tag kann dabei wegfallen (Feiertag)
    function useRegion() {
        window.clearTimeout(placeTimer);
        var region = window.xomoxPlace.value().request;
        region = region && region.region || '';
        if (region === st.region) return;
        st.region = region;
        if (st.step !== 1) return;  // beim Zurückkommen und beim Weitergehen wird ohnehin geprüft
        note($('rq-day-note'), '');
        showMonth().then(function (days) {
            var day = st.day;
            if (!days || !day || st.region !== region) return;
            loadDays(monthOf(day), region).then(function (res) {
                if (res.status === 200 && res.days.indexOf(day) < 0 && st.day === day && st.region === region) dropDay();
            });
        });
    }

    // ---------- Schritte 2 und 3: Zeiten ----------
    function drawTimes(which, focusTime) {
        var box = $('rq-' + which), byDay = {};
        st.times[which].forEach(function (s) { (byDay[s.start.slice(0, 10)] = byDay[s.start.slice(0, 10)] || []).push(s); });
        var days = Object.keys(byDay).sort();
        if (!byDay[st.open[which]]) st.open[which] = st[which] ? st[which].start.slice(0, 10) : days[0];
        var chips = el('div', { 'class': 'rq-days', role: 'group', 'aria-label': T.days_label });
        days.forEach(function (day) {
            chips.append(el('button', { type: 'button', 'class': 'bk-slot', 'data-open': day,
                'aria-pressed': String(day === st.open[which]), 'aria-label': longDay(day) },
            dayText(day, { weekday: 'short', day: 'numeric', month: 'long' })));
        });
        var id = 'rq-' + which + '-times', open = st.open[which];
        var list = el('div', { 'class': 'bk-slot-list', role: 'group', 'aria-labelledby': id });
        (byDay[open] || []).forEach(function (s) {
            list.append(el('button', { type: 'button', 'class': 'bk-slot', 'data-start': s.start,
                'aria-pressed': String(!!st[which] && st[which].start === s.start),
                'aria-label': longDay(open) + ', ' + span(s) }, hhmm(s.start)));
        });
        box.replaceChildren(chips, el('h3', { id: id }, fmt(T.times_on, { day: longDay(open) })), list);
        if (focusTime) box.querySelector('[data-open="' + open + '"]').focus({ preventScroll: true });
    }
    function pickTime(which, e) {
        var b = e.target.closest('button');
        if (!b) return;
        if (b.hasAttribute('data-open')) {
            st.open[which] = b.getAttribute('data-open');
            drawTimes(which, true);
            return;
        }
        st[which] = st.times[which].filter(function (s) { return s.start === b.getAttribute('data-start'); })[0];
        st.lost[which] = '';
        note($('rq-' + which + '-note'), '');
        $('rq-' + which).querySelectorAll('[data-start]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        renderSummary();
    }
    // Zeiten zum neuen Tag: eine schon gewählte bleibt, wenn es sie noch gibt
    function useTimes(times) {
        st.times = times;
        Object.keys(other).forEach(function (which) {
            if (!st[which]) return;
            var same = times[which].filter(function (s) { return s.start === st[which].start; })[0];
            st[which] = same || null;
            if (!same) {
                st.lost[which] = T[which + '_lost'];
                st.open[which] = null;
            }
        });
        renderSummary();
    }

    // ---------- Schritt 4: Angaben ----------
    // Regeln wie am Server (booking_public.py: _PACKAGE_TEXTS, _package_text_error), damit der Fehler gleich am Feld steht
    var MAIL = /^[^@\s<>,;"'()]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
    var LINK = /:\/\/|www\.|@/i;
    var DOMAIN = /[a-z]{2,}\.[a-z]{2,}\/|[a-z]{2,}\.(com|net|org|info|biz|de|ch|at|eu|uk|io|co|me|ru|cn|xyz|top|app|online|site|shop|club|link|click|live|store|ly|gl|to|gg|tk|ml|ga|cf|nl|fr|it|es|pl|be|us|ai|tv|cc|ws|su|in)(?=$|[\s/,;:!?)])/i;
    var FIELDS = ['goal', 'company', 'first_name', 'last_name', 'email', 'phone', 'street', 'zip', 'city', 'address',
        'invoice_email', 'reference'];  // Reihenfolge wie auf der Seite
    function used(name) { return name !== 'address' || $('rq-other').checked; }
    function value(name) {
        var input = $('rq-' + name);
        return used(name) ? clean(input.value, input.tagName === 'TEXTAREA') : '';
    }
    function problem(name) {
        var v = value(name);
        if (!used(name)) return '';
        if (!v) return $('rq-' + name).required ? T.fill : '';
        if (name === 'goal') return '';
        if (name === 'email' || name === 'invoice_email') return MAIL.test(v) ? '' : T.bad_email;
        if (name === 'phone') return /^[0-9+()/. -]{5,40}$/.test(v) ? '' : T.bad_phone;
        if (name === 'zip') return /^[A-Za-z0-9][A-Za-z0-9 -]{2,11}$/.test(v) ? '' : T.bad_zip;
        if (LINK.test(v) || /^(first_name|last_name|address)$/.test(name) && DOMAIN.test(v)) return T.bad_link;
        return name === 'address' && v.split('\n').length > 4 ? T.bad_lines : '';
    }
    // Nicht nur beim Anklicken: Nach dem Zurück des Browsers stellt Chrome das Häkchen selbst wieder her
    function syncAddress() {
        var v = window.xomoxPlace.value();
        $('rq-address-field').hidden = !used('address');
        $('rq-other-hint').textContent = v.name ? fmt(T.other_hint, { place: v.name }) : '';
    }
    // Fehler am Feld: nur anhängen, das Ortsfeld braucht seine eigene Beschreibung weiter
    function setError(input, text) {
        clearError(input);
        var id = input.id + '-error';
        var described = (input.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
        input.after(el('p', { 'class': 'bk-error', id: id }, text));
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', [id].concat(described).join(' '));
    }
    function clearError(input) {
        var id = input.id + '-error', old = $(id);
        if (!old) return;
        old.remove();
        input.removeAttribute('aria-invalid');
        var rest = input.getAttribute('aria-describedby').split(' ').filter(function (x) { return x !== id; });
        if (rest.length) input.setAttribute('aria-describedby', rest.join(' '));
        else input.removeAttribute('aria-describedby');
    }
    function checkDetails() {  // erstes Feld mit Fehler oder null
        var first = null;
        FIELDS.forEach(function (name) {
            var input = $('rq-' + name), text = problem(name);
            if (text) setError(input, text);
            else clearError(input);
            if (text && !first) first = input;
        });
        return first;
    }

    // ---------- Schritt 5: Übersicht ----------
    function row(list, term, lines, step) {
        var dd = el('dd', {});
        lines.filter(Boolean).forEach(function (line, i) {
            if (i) dd.append(el('br'));
            dd.append(line);
        });
        if (step) {
            var b = el('button', { type: 'button', 'class': 'rq-link', 'data-go': step }, T.change);
            b.setAttribute('aria-label', T.change + ': ' + term);
            dd.append(el('br'), b);
        }
        list.append(el('dt', {}, term), dd);
    }
    function drawReview() {
        var list = $('rq-review'), v = window.xomoxPlace.value(), p = price();
        list.replaceChildren();
        row(list, T.day, [when(st.day, mainSpan()), fmt(T.in_place, { place: v.request.place })], 1);
        row(list, T.before, [slotNode(st.before)], 2);
        row(list, T.after, [slotNode(st.after)], 3);
        row(list, T.r_goal, value('goal').split('\n'), 4);
        if (sendAnswers()) row(list, T.r_answers, [T.r_answers_on], 4);
        row(list, T.r_contact, [value('first_name') + ' ' + value('last_name'), value('email'), value('phone')], 4);
        row(list, T.r_billing, [value('company'), value('street'), value('zip') + ' ' + value('city')], 4);
        row(list, T.r_address, used('address') ? value('address').split('\n')
            : [T.r_same, elsewhere(v) && fmt(T.r_same_check, { place: v.request.place })], 4);
        if (value('invoice_email')) row(list, T.r_invoice_email, [value('invoice_email')], 4);
        if (value('reference')) row(list, T.r_reference, [value('reference')], 4);
        row(list, p.label, [el('strong', {}, p.amount), p.note]);
    }
    // Rechnungsadresse offenbar nicht am Ort des Lösungstags („3000 Bern 7“ zählt als Bern)
    function elsewhere(v) {
        return !(v.zip && v.zip === value('zip')) && value('city').toLowerCase().indexOf((v.name || v.request.place).toLowerCase()) !== 0;
    }
    function sendAnswers() { return !!answers && $('rq-answers-on').checked; }

    // ---------- Ihre Auswahl ----------
    function price() {
        var state = window.xomoxPlace.value().state;
        if (state === 'included' || state === 'extra') return { label: T.total, amount: T.amounts[state], note: T.price_known };
        return { label: T.price, amount: T.amounts.open, note: state === 'unknown' ? T.price_unknown : T.price_open };
    }
    function renderSummary() {
        var v = window.xomoxPlace.value(), p = price();
        var day = $('rq-sum-day');
        day.replaceChildren(st.day ? when(st.day, mainSpan()) : T.not_chosen);
        if (v.ready && v.name) day.append(el('br'), fmt(T.in_place, { place: v.name }));
        $('rq-sum-before').replaceChildren(st.before ? slotNode(st.before) : T.not_chosen);
        $('rq-sum-after').replaceChildren(st.after ? slotNode(st.after) : T.not_chosen);
        $('rq-sum-price-label').textContent = p.label;
        $('rq-sum-price').replaceChildren(el('strong', {}, p.amount), el('br'), p.note);
        $('rq-price-line').replaceChildren(p.label + ': ', el('strong', {}, p.amount), ' ' + p.note);
    }

    // ---------- Schrittwechsel ----------
    // how: 'push' = neuer Eintrag im Verlauf, sonst nicht. quiet = Fokus setzt der Aufrufer.
    function show(step, how, quiet) {
        st.step = step;
        st.reached = Math.max(st.reached, step);
        if (step === STEPS) st.review = true;
        form.querySelectorAll('section[data-step]').forEach(function (s) { s.hidden = Number(s.getAttribute('data-step')) !== step; });
        $('rq-progress').querySelectorAll('button').forEach(function (b) {
            var n = Number(b.getAttribute('data-step'));
            b.disabled = n > st.reached;
            if (n === step) b.setAttribute('aria-current', 'step');
            else b.removeAttribute('aria-current');
        });
        syncAddress();
        ['before', 'after'].forEach(function (which, i) {
            if (step !== i + 2) return;
            drawTimes(which);
            note($('rq-' + which + '-note'), st.lost[which]);
        });
        if (step === STEPS) drawReview();
        root.classList.toggle('rq-checking', step === STEPS);
        $('rq-back').hidden = step === 1;
        $('rq-next').textContent = step === STEPS ? T.send : T.next;
        $('rq-price-line').hidden = step === STEPS;  // dort steht der Preis in der Übersicht
        $('rq-problem').replaceChildren();
        status('');
        if (how === 'push') window.history.pushState({ rq: step }, '');
        if (step === 1 && $('rq-calendar').getAttribute('data-region') !== st.region) showMonth();
        if (quiet) return;
        root.scrollIntoView({ block: 'start' });
        form.querySelector('section[data-step="' + step + '"] h2').focus({ preventScroll: true });
    }

    var goRun = 0;
    /* Zu einem Schritt gehen. Vorwärts nur, wenn alle davor stimmen, sonst zum ersten, an dem etwas fehlt: gleicher Weg
       für „Weiter“, die Schrittleiste, „Ändern“ und das Vorwärts des Browsers. */
    function go(target, how) {
        if (st.sending || st.done) return Promise.resolve();
        var run = ++goRun, next = $('rq-next');
        if (target <= st.step) {
            next.removeAttribute('aria-busy');
            show(target, how);
            return Promise.resolve();
        }
        next.setAttribute('aria-busy', 'true');
        return CHECKS.slice(0, target - 1).reduce(function (before, check) {
            return before.then(function (ok) { return ok && run === goRun ? check(run) : false; });
        }, Promise.resolve(true)).then(function (ok) {
            if (run !== goRun) return;
            next.removeAttribute('aria-busy');
            if (ok) show(target, how);
        });
    }
    function reveal(step) { if (st.step !== step) show(step, 'push', true); }

    var CHECKS = [checkDay, checkTime('before', 2), checkTime('after', 3), function () {
        var bad = checkDetails();
        if (!bad) return true;
        reveal(4);
        bad.focus();
        return false;
    }];

    function checkTime(which, step) {
        return function () {
            if (st[which]) return true;
            reveal(step);
            note($('rq-' + which + '-note'), st.lost[which] || T['need_' + which]);
            var first = $('rq-' + which).querySelector('[data-start]');
            if (first) first.focus();
            return false;
        };
    }

    // Solange die Ortsliste noch lädt, steht der Ort nicht fest: auf die nächste Meldung des Ortsfelds warten
    function settledPlace() {
        var v = window.xomoxPlace.value();
        if (!v.ready && document.activeElement === $('pl-input')) {
            $('pl-input').blur();  // wertet sofort aus, was dasteht
            v = window.xomoxPlace.value();
        }
        if (v.state !== 'typing') return Promise.resolve(v);
        status(T.wait_place);
        return new Promise(function (resolve) {
            $('pl').addEventListener('xomox:place', function (e) { resolve(e.detail); }, { once: true });
        });
    }

    function checkDay(run) {
        return settledPlace().then(function (v) {
            if (run !== goRun) return false;
            status('');
            if (v.state === 'typing') return false;  // inzwischen wird weitergetippt
            var placeError = v.state === 'empty' ? T.need_place : v.state === 'choose' ? T.choose_place
                : v.state === 'unknown' && LINK.test(v.request.place) ? T.bad_link : '';
            if (!st.day || placeError) {
                reveal(1);
                if (placeError) {
                    $('pl-input').focus();  // öffnet bei „choose“ die Liste
                    setError($('pl-input'), placeError);
                }
                if (!st.day) {
                    if (!$('rq-day-note').querySelector('a')) note($('rq-day-note'), T.need_day);  // Ladefehler stehen lassen
                    var first = $('rq-calendar').querySelector('button');
                    if (first) first.focus();
                }
                return false;
            }
            useRegionNow(v);
            status(T.loading_times);
            var day = st.day, region = st.region, place = JSON.stringify(v.request);
            return loadTimes(day, region).then(function (times) {
                if (run !== goRun) return false;
                var changed = JSON.stringify(window.xomoxPlace.value().request) !== place;
                if (changed && document.activeElement === $('pl-input')) {  // es wird noch getippt
                    status('');
                    return false;
                }
                if (changed || st.day !== day || st.region !== region) return checkDay(run);  // inzwischen anders gewählt
                status('');
                if (times.status !== 200) {
                    reveal(1);
                    mailNote($('rq-problem'), T.err_load);
                    return false;
                }
                if (!times.free) {
                    reveal(1);
                    dropDay().then(function () {
                        var first = $('rq-calendar').querySelector('button');
                        if (first && st.step === 1) first.focus();
                    });
                    return false;
                }
                useTimes(times);
                return true;
            });
        });
    }
    function useRegionNow(v) {
        window.clearTimeout(placeTimer);
        st.region = v.request.region || '';
    }

    // ---------- Absenden ----------
    function requestBody() {
        var parts = [{ part: st.plan.before, start: st.before.start }, { part: st.plan.after, start: st.after.start }];
        var body = Object.assign({ package: PACKAGE, date: st.day, parts: parts, language: T.lang },
            window.xomoxPlace.value().request);
        body.place = clean(body.place);
        FIELDS.forEach(function (name) { if (value(name)) body[name] = value(name); });
        if (sendAnswers()) body.goal += '\n\n' + answers;
        if ($('rq-website').value) body.website = $('rq-website').value;
        return body;
    }

    function send() {
        if (st.sending || st.done) return;
        var body;
        try { body = requestBody(); } catch (e) { return problemNote(T.err_off); }
        lock(true);  // ein Doppelklick ergibt nur eine Anfrage
        $('rq-problem').replaceChildren();
        status(T.sending);
        post('package-requests', body, SEND_MS).then(function (res) {
            status('');
            if (res.status === 201) return finish(res.data);
            return refused(res);  // bis die Folgen klar sind (Zeiten neu laden), bleibt alles gesperrt
        }).catch(function () {  // unerwartete Antwort: nie gesperrt stehen bleiben
            status('');
            st.unsure = st.day;
            if (!st.done) problemNote(T.err_unsure);
        }).then(function () { lock(false); });
    }
    function lock(on) {
        st.sending = on;
        $('rq-next').disabled = $('rq-back').disabled = on;
    }

    function refused(res) {
        var d = res.data;
        // Nach einer unklaren Antwort kann die erste Anfrage den Tag selbst belegen. Nennt der Server für denselben Tag nur
        // Briefing oder Debriefing, ist der Tag frei und die erste Anfrage nicht angekommen.
        if (res.status === 409 && st.unsure && !(d.part > 0 && st.day === st.unsure)) return problemNote(T.err_unsure);
        if (res.status === 409 && typeof d.part === 'number') return taken(d.part);
        if (res.status === 422 && d.fields && typeof d.fields === 'object' && wrongFields(d.fields)) return null;
        if (res.status === 429) return problemNote(T.err_many);
        if (res.status === 0 || res.status >= 500 && res.status !== 503) {
            st.unsure = st.day;
            return problemNote(T.err_unsure);
        }
        return problemNote(T.err_off);
    }
    function problemNote(text) {
        lock(false);
        mailNote($('rq-problem'), text);
        $('rq-problem').scrollIntoView({ block: 'nearest' });
        $('rq-next').focus({ preventScroll: true });
    }

    // Ein Termin ist inzwischen weg: nur diesen neu wählen, alles andere bleibt
    function taken(part) {
        var which = part === st.plan.before ? 'before' : part === st.plan.after ? 'after' : '';
        monthCache = {};
        timesCache = {};
        if (part !== 0 && !which) return problemNote(T.err_off);
        var lose = function () {
            reveal(1);
            return dropDay().then(function () {
                var first = $('rq-calendar').querySelector('button');
                if (first && st.step === 1) first.focus();
            });
        };
        if (!which) return lose();
        st[which] = null;
        st.lost[which] = T.time_gone;
        renderSummary();
        status(T.loading_times);
        return loadTimes(st.day, st.region).then(function (times) {
            status('');
            if (times.status !== 200) {
                // Ohne neue Zeiten lässt sich hier nichts wählen: „Weiter“ in Schritt 1 lädt sie noch einmal
                reveal(1);
                note($('rq-day-note'), T.time_gone_retry);
                return problemNote(T.err_load);
            }
            if (!times.free) return lose();
            useTimes(times);
            var step = which === 'before' ? 2 : 3;
            show(step, 'push', true);
            var first = $('rq-' + which).querySelector('[data-start]');
            if (first) first.focus();
            return null;
        });
    }

    function wrongFields(fields) {
        if (fields.place) {
            show(1, 'push', true);
            $('pl-input').focus();
            setError($('pl-input'), T.bad_field);
            return true;
        }
        var bad = FIELDS.filter(function (name) { return fields[name]; });
        if (!bad.length) return false;
        show(4, 'push', true);
        // Eigener Text: Die Meldungen des Servers gibt es nur auf Deutsch
        bad.forEach(function (name) { setError($('rq-' + name), problem(name) || T.bad_field); });
        $('rq-' + bad[0]).focus();
        return true;
    }

    function finish(d) {
        st.done = true;
        form.hidden = $('rq-progress').hidden = $('rq-summary').hidden = true;
        root.classList.add('rq-finished');
        var list = $('rq-done-dates');
        row(list, T.day, [d.main && d.main.start ? slotNode(d.main) : when(st.day, mainSpan())]);
        ['before', 'after'].forEach(function (which) {
            var part = (d.parts || []).filter(function (p) { return p.part === st.plan[which]; })[0];
            row(list, T[which], [slotNode(part || st[which])]);
        });
        $('rq-done-preview').hidden = !st.preview;
        $('rq-done').hidden = false;
        root.scrollIntoView({ block: 'start' });
        $('rq-done').querySelector('h2').focus({ preventScroll: true });
    }

    // ---------- Bedienung ----------
    function bind() {
        $('rq-prev').addEventListener('click', function () { turn(-1); });
        $('rq-next-month').addEventListener('click', function () { turn(1); });
        function turn(n) {
            st.month = addMonths(st.month, n);
            note($('rq-day-note'), '');
            showMonth();
        }
        $('rq-calendar').addEventListener('click', function (e) {
            var b = e.target.closest('button[data-day]');
            // Lädt der Kalender gerade für einen anderen Kanton neu, zählt der Klick trotzdem; geprüft wird danach
            if (!b || monthOf(b.getAttribute('data-day')) !== st.month) return;
            st.day = b.getAttribute('data-day');
            $('rq-calendar').querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
            note($('rq-day-note'), '');
            renderSummary();
        });
        ['before', 'after'].forEach(function (which) {
            $('rq-' + which).addEventListener('click', function (e) { pickTime(which, e); });
        });
        $('pl').addEventListener('xomox:place', onPlace);
        form.addEventListener('submit', function () {
            if (st.step === STEPS) send();
            // Wer die Übersicht schon gesehen hat und etwas ändert, kommt gleich dorthin zurück
            else go(st.review ? STEPS : st.step + 1, 'push');
        });
        $('rq-back').addEventListener('click', function () { go(st.step - 1, 'push'); });
        $('rq-progress').addEventListener('click', function (e) {
            var b = e.target.closest('button');
            if (b && Number(b.getAttribute('data-step')) !== st.step) go(Number(b.getAttribute('data-step')), 'push');
        });
        $('rq-review').addEventListener('click', function (e) {
            var b = e.target.closest('[data-go]');
            if (b) go(Number(b.getAttribute('data-go')), 'push');
        });
        form.addEventListener('input', function (e) {
            if (e.target.id && e.target.id !== 'pl-input') clearError(e.target);
        });
        $('rq-other').addEventListener('change', function () {
            syncAddress();
            clearError($('rq-address'));
        });
        // Die offene Ortsliste schiebt nach unten, was darunter steht. Ohne das schliesst sie beim Drücken, der Knopf rutscht
        // unter dem Zeiger weg und der Klick geht verloren.
        document.addEventListener('mousedown', function (e) {
            if (!$('pl-list').hidden && e.target.closest('a, button')) e.preventDefault();
        });
        // Zurück und Vorwärts des Browsers; andere Einträge (Sprungmarken) gehen die Seite nichts an
        window.history.replaceState({ rq: 1 }, '');
        window.addEventListener('popstate', function (e) {
            if (!e.state || !e.state.rq) return;
            if (st.sending) window.history.pushState({ rq: st.step }, '');  // hier bleiben, bis die Antwort da ist
            // Nach der Bestätigung und nach einem Neuladen gibt es diese Schritte nicht mehr: gleich weiter zurück
            else if (st.done || e.state.rq > st.reached) window.history.back();
            else go(e.state.rq, '');
        });
    }

    var active = false;
    function start() {
        if (active) return;
        active = true;
        $('rq-preview').hidden = !st.preview;
        if (answers) {
            $('rq-answers').hidden = false;
            $('rq-answers-text').textContent = answers;
        }
        // Solange der Kalender lädt, würde Enter im Ortsfeld die Seite neu laden
        form.addEventListener('submit', function (e) { e.preventDefault(); });
        $('rq-next').disabled = true;
        fallback.hidden = true;
        root.hidden = false;
        st.month = monthOf(today());
        $('rq-month').textContent = monthName(st.month) + ' ' + st.month.slice(0, 4);
        status(T.loading);
        firstMonth().then(function (code) {
            // Beim ersten Laden keine Antwort: gleich der Weg per E-Mail, statt eines Formulars, das nicht geht
            if (code !== 200) return showFallback();
            bind();
            $('rq-next').disabled = false;
            renderSummary();
            show(1, '', true);
            useRegion();  // Browser füllt das Ortsfeld beim Zurückgehen manchmal wieder aus
            return null;
        });
    }
    function wantsPreview() { return new URLSearchParams(location.hash.slice(1)).has('vorschau'); }
    function boot() {
        if (active || !(READY || wantsPreview())) return;
        st.preview = wantsPreview();
        start();
    }
    window.addEventListener('hashchange', function () {
        // #vorschau nachträglich ergänzt: neu laden, sonst ginge eine echte Anfrage hinaus
        if (active && wantsPreview() && !st.preview) window.location.reload();
        else boot();
    });
    // place.js wird nach diesem Skript geladen; ohne sie gibt es kein Ortsfeld und damit nur den Weg per E-Mail
    document.addEventListener('DOMContentLoaded', function () { if (window.xomoxPlace) boot(); });

    // ---------- Vorschau (#vorschau): Antworten wie die echte API, ohne Server ----------
    function mock(path, body) {
        var earliest = addDays(today(), 14), answer = {};
        // Beispielkalender: einzelne belegte Tage; ausserhalb des Kantons Zürich dazu ein Feiertag je Monat
        function open(day) {
            var no = Number(day.slice(8));
            var holiday = body.region && body.region !== 'CH-ZH' && no >= 8 && no <= 14 && weekday(day) === 3;
            return weekday(day) < 5 && day >= earliest && no % 4 !== 1 && !holiday;
        }
        function workdays(day, step, from, to) {
            var list = [], n = 0;
            while (n < to) {
                day = addDays(day, step);
                if (weekday(day) > 4) continue;
                n++;
                if (n >= from) list.push(day);
            }
            return list.sort();
        }
        function slots(days, minutes) {
            var list = [];
            days.forEach(function (day) {
                for (var t = 9 * 60; t + minutes <= 17 * 60; t += 30) {
                    if (t < 14 * 60 && t + minutes > 12 * 60 || (Number(day.slice(8)) + t / 30) % 3 === 0) continue;
                    list.push({ start: day + 'T' + clock(t) + ':00+01:00', end: day + 'T' + clock(t + minutes) + ':00+01:00' });
                }
            });
            return list;
        }
        if (path === 'package-days') {
            answer = { days: [], package: { main: { start: '09:00', minutes: 480 },
                parts: [{ part: 1, when: 'before', minutes: 90 }, { part: 2, when: 'after', minutes: 60 }] } };
            for (var day = body.from; day <= body.to; day = addDays(day, 1)) if (open(day)) answer.days.push(day);
        } else if (path === 'package-times') {
            var first = addDays(body.date, -14);
            answer = { main: open(body.date) ? { start: body.date + 'T09:00:00+01:00', end: body.date + 'T17:00:00+01:00' } : null,
                parts: [{ part: 1, slots: slots(workdays(body.date, -1, 3, 10).filter(function (d) { return d >= first; }), 90) },
                    { part: 2, slots: slots(workdays(body.date, 1, 1, 5), 60) }] };
        }
        return new Promise(function (resolve) {
            window.setTimeout(function () { resolve({ status: path === 'package-requests' ? 201 : 200, data: answer }); }, 250);
        });
    }
})();
