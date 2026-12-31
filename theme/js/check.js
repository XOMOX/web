/* Vorab-Check / Selbsteinschätzung für xomox.swiss (US #304).
   - Fragen, Regeln und alle Texte kommen aus <script id="ck-data"> (content/check/questions.<lang>.json,
     beim Build von pelicanconf.py geprüft). Hier stehen keine Frage- oder Ergebnistexte.
   - Läuft nur im Browser: keine Anfrage an einen Server. Antworten verlassen den Browser nur, wenn die Person
     bucht (Nachricht wird über sessionStorage an die Terminbuchung übergeben) oder selbst eine E-Mail schickt.
   - Zwischenstand nur als Komfort in localStorage; ist der Speicher gesperrt, läuft der Check trotzdem.
   Regeln: "when" = {Frage: [Werte]}; "?" = keine Angabe, "*" = irgendeine Angabe; alle Fragen müssen passen, mit
   "any": true genügt eine. Ergebnis (US #353): „larger“, sobald ein Grund dafür zutrifft, sonst „talk“, sobald ein
   Grund dafür zutrifft, sonst „fits“. Gezeigt werden die zutreffenden Gründe des Ergebnisses. */
(function () {
    'use strict';

    var root = document.getElementById('ck');
    var dataEl = document.getElementById('ck-data');
    if (!root || !dataEl) return;
    var D = JSON.parse(dataEl.textContent);
    var UI = D.ui;
    var LANG = document.documentElement.lang || 'de';
    var STORE_KEY = 'xomox-check-v2-' + LANG;
    var OLD_STORE_KEYS = ['xomox-check-v1-de', 'xomox-check-v1-en'];  // Check bis US #353 mit anderen Fragen: verwerfen
    var RESULTS = ['larger', 'talk', 'fits'];       // Vorrang, wie _CHECK_RESULTS in pelicanconf.py
    var HANDOFF_KEY = 'xomox-booking-message';  // liest booking.js (Feld „Nachricht“)
    var REQUEST_KEY = 'xomox-request-message';  // liest request-form.js (Seite „Lösungstag anfragen“)
    var MSG_MAX = 2000;                          // Grenze der Buchungs-API für die Nachricht
    var MAIL_MAX = 1900;  // Länge des ganzen mailto-Links
    var BOOKING = root.getAttribute('data-booking');
    var REQUEST = root.getAttribute('data-request');
    var OFFER = root.getAttribute('data-offer');
    var CALL = root.getAttribute('data-call');
    var EMAIL = root.getAttribute('data-email');

    var questions = {};
    D.steps.forEach(function (s) { s.questions.forEach(function (q) { questions[q.id] = q; }); });

    var state = load() || { answers: {}, texts: {}, step: 0, done: false };

    // ---------- Speicher (nur Komfort) ----------
    function load() {
        try {
            OLD_STORE_KEYS.forEach(function (k) { window.localStorage.removeItem(k); });
            var s = JSON.parse(window.localStorage.getItem(STORE_KEY));
            if (s && typeof s === 'object' && s.answers) {
                s.texts = s.texts || {};
                s.step = Math.min(Math.max(+s.step || 0, 0), D.steps.length - 1);
                return s;
            }
        } catch (e) { /* gesperrt oder kaputt: ohne Speicher weiter */ }
        return null;
    }
    function save() {
        try { window.localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* egal */ }
    }
    function clearStore() {
        try { window.localStorage.removeItem(STORE_KEY); } catch (e) { /* egal */ }
    }

    // ---------- Hilfen ----------
    function el(tag, attrs, children) {
        var n = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) {
            if (k === 'text') n.textContent = attrs[k];
            else if (k === 'class') n.className = attrs[k];
            else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
        });
        (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
        return n;
    }
    function esc(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function optionOf(q, value) {
        for (var i = 0; i < (q.options || []).length; i++) if (q.options[i].value === value) return q.options[i];
        return null;
    }

    // ---------- Antworten und Regeln ----------
    /* Antwort einer Frage oder null (keine Angabe). Werte, die es nicht mehr gibt, zählen als keine Angabe – sonst
       träfe keine Regel zu und das Ergebnis hiesse „Passt gut“. */
    function answerOf(qid) {
        var q = questions[qid];
        if (!q) return null;
        var a = state.answers[qid];
        if (q.type === 'text') return (typeof a === 'string' && a.trim()) ? a.trim() : null;
        if (q.type === 'multi') {
            a = Array.isArray(a) ? a.filter(function (v) { return optionOf(q, v); }) : [];
            return a.length ? a : null;
        }
        return optionOf(q, a) ? a : null;
    }

    function matches(rule) {
        var keys = Object.keys(rule.when || {});
        var test = function (qid) {
            var a = answerOf(qid);
            return rule.when[qid].some(function (v) {
                if (v === '?') return a === null;
                if (v === '*') return a !== null;
                if (a === null) return false;
                return Array.isArray(a) ? a.indexOf(v) >= 0 : a === v;
            });
        };
        return rule.any ? keys.some(test) : keys.every(test);
    }

    function evaluate() {
        var hits = D.reasons.filter(matches);
        var of = function (key) { return hits.filter(function (r) { return r.result === key; }); };
        var key = RESULTS.filter(function (k) { return k === 'fits' || of(k).length; })[0];
        return {
            key: key,
            name: D.results[key].name,
            text: D.results[key].text,
            reasons: of(key).map(function (r) { return r.text; }),
            checklist: D.checklist.filter(function (c) { return !c.when || matches(c); }).map(function (c) { return c.text; })
        };
    }

    /* Antwort als Text; maxLen kürzt Freitexte (für die Buchungsnachricht). */
    function answerText(q, maxLen) {
        var a = answerOf(q.id);
        if (a === null) return null;
        var cut = function (s) {
            s = String(s).replace(/\s+/g, ' ').trim();
            return (maxLen && s.length > maxLen) ? { s: s.slice(0, maxLen - 1).replace(/[\uD800-\uDBFF]$/, '').trim() + '…', cut: true } : { s: s, cut: false };
        };
        var parts = [], truncated = false;
        (Array.isArray(a) ? a : [a]).forEach(function (v) {
            if (q.type === 'text') { var c = cut(v); parts.push(c.s); truncated = truncated || c.cut; return; }
            var o = optionOf(q, v);
            var label = o ? o.label : v;
            var extra = o && o.extra ? String(state.texts[q.id + ':' + v] || '').trim() : '';
            if (extra) { var c2 = cut(extra); label += ': ' + c2.s; truncated = truncated || c2.cut; }
            parts.push(label);
        });
        return { s: parts.join(', '), cut: truncated };
    }

    /* Statusmeldung in einer role="status"-Region – leicht verzögert, damit Screenreader sie ansagen. */
    function announce(region, text) {
        if (!region) return;
        region.textContent = '';
        setTimeout(function () { region.textContent = text; }, 100);
    }

    // ---------- Texte für Mail, Kopieren, Download, Buchung ----------
    function fullText() {
        var r = evaluate(), lines = [UI.summary_head + ' – ' + UI.result_title + ': ' + r.name, r.text, '', UI.why_title + ':'];
        r.reasons.forEach(function (t) { lines.push('- ' + t); });
        lines.push(UI.estimate);
        lines.push('', UI.checklist_title + ':');
        r.checklist.forEach(function (c) { lines.push('- ' + c); });
        lines.push('', UI.answers_title + ':');
        D.steps.forEach(function (s) {
            lines.push('', s.title);
            s.questions.forEach(function (q) {
                var t = answerText(q);
                lines.push(q.id + ' ' + q.label + ' ' + (t ? t.s : UI.no_answer));
            });
        });
        return lines.join('\n');
    }

    /* Kurzfassung der Antworten, so ausführlich wie passt: erst Freitexte kürzen, dann die Gründe weglassen, zuletzt
       Zeilen am Ende. passt(text) prüft die Länge; ohne Angabe gilt die Grenze des Feldes „Nachricht“ der Buchung. */
    function compactText(passt) {
        passt = passt || function (t) { return t.length < MSG_MAX; };
        var r = evaluate(), limits = [200, 120, 80, 50, 30], lines;
        for (var v = 0; v < 2; v++) {
            var head = [UI.summary_head + ' – ' + UI.result_title + ': ' + r.name].concat(
                v ? [] : r.reasons.map(function (t) { return '- ' + t; }), ['', UI.answers_title + ':']);
            for (var i = 0; i < limits.length; i++) {
                var cut = v > 0;
                lines = head.slice();
                D.steps.forEach(function (s) {
                    s.questions.forEach(function (q) {
                        var t = answerText(q, limits[i]);
                        if (!t) return;
                        cut = cut || t.cut;
                        lines.push(q.id + ' ' + q.short + ': ' + t.s);
                    });
                });
                var text = lines.concat(cut ? [UI.truncated] : []).join('\n');
                if (passt(text)) return text;
            }
        }
        while (lines.length > 1 && !passt(lines.concat(UI.truncated).join('\n'))) lines.pop();
        return lines.concat(UI.truncated).join('\n');
    }

    function htmlDocument() {
        var r = evaluate();
        var h = ['<!DOCTYPE html><html lang="' + esc(LANG) + '"><head><meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width, initial-scale=1">',
            '<title>' + esc(UI.title_mail) + '</title>',
            '<style>body{font-family:system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;line-height:1.5;color:#1d1d1f}',
            'dt{font-weight:600;margin-top:.75rem}dd{margin:0}h2{margin-top:2rem}</style></head><body>',
            '<h1>' + esc(UI.result_title) + '</h1>',
            '<p><strong>' + esc(r.name) + '</strong><br>' + esc(r.text) + '</p>', '<h2>' + esc(UI.why_title) + '</h2><ul>'];
        r.reasons.forEach(function (t) { h.push('<li>' + esc(t) + '</li>'); });
        h.push('</ul><p>' + esc(UI.estimate) + '</p>');
        h.push('<h2>' + esc(UI.checklist_title) + '</h2><ul>');
        r.checklist.forEach(function (c) { h.push('<li>' + esc(c) + '</li>'); });
        h.push('</ul><h2>' + esc(UI.answers_title) + '</h2>');
        D.steps.forEach(function (s) {
            h.push('<h3>' + esc(s.title) + '</h3><dl>');
            s.questions.forEach(function (q) {
                var t = answerText(q);
                h.push('<dt>' + esc(q.id + ' ' + q.label) + '</dt><dd>' + esc(t ? t.s : UI.no_answer) + '</dd>');
            });
            h.push('</dl>');
        });
        h.push('</body></html>');
        return h.join('\n');
    }

    function download(content, type, ext) {
        var blob = new Blob([content], { type: type + ';charset=utf-8' });
        var a = el('a', { href: URL.createObjectURL(blob), download: UI.file_name + '.' + ext });
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    }

    /* Text für die E-Mail: Anrede, Kurzfassung, Schluss. Gemessen wird der fertige Link: Umlaute und Umbrüche werden
       darin länger, und manche Mailprogramme schneiden ab rund 2000 Zeichen ab oder öffnen sich gar nicht. */
    function mailText(greeting) {
        var wrap = function (t) { return greeting + '\n' + t + '\n\n' + UI.mail_attach + '\n' + UI.mail_closing; };
        return wrap(compactText(function (t) { return mailtoHref(wrap(t)).length <= MAIL_MAX; }));
    }

    function mailtoHref(body) {
        return 'mailto:' + EMAIL + '?subject=' + encodeURIComponent(UI.title_mail) + '&body=' + encodeURIComponent(body);
    }

    // ---------- Darstellung: Schritte ----------
    function renderQuestion(q) {
        var a = state.answers[q.id];
        var name = 'ck-' + q.id.replace(/\W/g, '-');
        if (q.type === 'text') {
            var ta = el('textarea', { id: name, name: name, rows: 3, maxlength: 1000, placeholder: q.placeholder || false });
            ta.value = typeof a === 'string' ? a : '';
            ta.addEventListener('input', function () { state.answers[q.id] = ta.value; save(); });
            return el('div', { class: 'ck-q' }, [el('label', { class: 'ck-q-label', 'for': name, text: q.label }), ta]);
        }
        var fs = el('fieldset', { class: 'ck-q' }, [el('legend', { class: 'ck-q-label', text: q.label })]);
        var list = el('div', { class: 'ck-options' });
        q.options.forEach(function (o, i) {
            var id = name + '-' + i;
            var checked = q.type === 'multi' ? (Array.isArray(a) && a.indexOf(o.value) >= 0) : a === o.value;
            var input = el('input', { type: q.type === 'multi' ? 'checkbox' : 'radio', id: id, name: name, value: o.value, checked: checked });
            var row = el('div', { class: 'ck-option' }, [el('label', { 'for': id }, [input, el('span', { text: o.label })])]);
            var extra = null;
            if (o.extra) {
                extra = el('input', { type: 'text', class: 'ck-extra', 'aria-label': o.label + ' – ' + UI.other_text,
                    placeholder: UI.other_text, maxlength: 200, hidden: !checked });
                extra.value = state.texts[q.id + ':' + o.value] || '';
                extra.addEventListener('input', function () { state.texts[q.id + ':' + o.value] = extra.value; save(); });
                row.appendChild(extra);
            }
            input.addEventListener('change', function () {
                if (q.type === 'multi') {
                    var cur = Array.isArray(state.answers[q.id]) ? state.answers[q.id].slice() : [];
                    var at = cur.indexOf(o.value);
                    if (input.checked && at < 0) cur.push(o.value);
                    if (!input.checked && at >= 0) cur.splice(at, 1);
                    // „exclusive“ (z. B. „Keine besonderen“) schliesst die übrigen Optionen aus und umgekehrt
                    if (input.checked) {
                        cur = cur.filter(function (v) {
                            if (v === o.value) return true;
                            var other = optionOf(q, v);
                            return !(o.exclusive || (other && other.exclusive));
                        });
                        list.querySelectorAll('input').forEach(function (x) { x.checked = cur.indexOf(x.value) >= 0; });
                    }
                    state.answers[q.id] = cur;
                } else {
                    state.answers[q.id] = o.value;
                }
                save();
                list.querySelectorAll('.ck-extra').forEach(function (x) {
                    x.hidden = !x.previousElementSibling.querySelector('input').checked;
                });
            });
            list.appendChild(row);
        });
        fs.appendChild(list);
        // Einfachauswahl wieder zurücknehmen können („keine Angabe“) – jede Frage ist freiwillig
        if (q.type === 'single') {
            var reset = el('button', { type: 'button', class: 'ck-btn ck-link ck-reset', text: UI.clear_choice, hidden: !a });
            reset.addEventListener('click', function () {
                delete state.answers[q.id];
                list.querySelectorAll('input[type="radio"]').forEach(function (x) { x.checked = false; });
                list.querySelectorAll('.ck-extra').forEach(function (x) { x.hidden = true; });
                reset.hidden = true;
                save();
                var first = list.querySelector('input');
                if (first) first.focus();
            });
            list.addEventListener('change', function () { reset.hidden = false; });
            fs.appendChild(reset);
        }
        return fs;
    }

    function renderStep() {
        var step = D.steps[state.step], total = D.steps.length, last = state.step === total - 1;
        var heading = el('h2', { id: 'ck-step-title', tabindex: '-1', text: step.title });
        var progressText = UI.progress.replace('{n}', state.step + 1).replace('{total}', total);
        var bar = el('div', { class: 'ck-progress', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': total,
            'aria-valuenow': state.step + 1, 'aria-valuetext': progressText },
            [el('span', { style: 'width:' + Math.round((state.step + 1) / total * 100) + '%' })]);
        var qs = el('div', { class: 'ck-questions' });
        step.questions.forEach(function (q) {
            qs.appendChild(el('div', { 'data-qid': q.id }, [renderQuestion(q)]));
        });
        var back = el('button', { type: 'button', class: 'ck-btn ck-secondary', disabled: state.step === 0, text: UI.back });
        var skip = el('button', { type: 'button', class: 'ck-btn ck-link', text: UI.skip_step });
        var next = el('button', { type: 'submit', class: 'ck-btn ck-primary', text: last ? UI.finish : UI.next });
        back.addEventListener('click', function () { go(state.step - 1); });
        skip.addEventListener('click', function () { last ? showResult() : go(state.step + 1); });
        var form = el('form', { class: 'ck-step', novalidate: true }, [
            el('p', { class: 'ck-progress-text', text: progressText }), bar, heading, qs,
            el('div', { class: 'ck-nav' }, [back, skip, next])
        ]);
        form.addEventListener('submit', function (e) { e.preventDefault(); last ? showResult() : go(state.step + 1); });
        return form;
    }

    function intro() {
        // Ohne Vorab-Check: oben auf der Seite, wo Lösungstag und Erstgespräch zur Wahl stehen
        var skipHref = BOOKING.split('#')[0] || ('mailto:' + EMAIL + '?subject=' + encodeURIComponent(UI.title_mail));
        return el('div', { class: 'ck-intro' }, [
            el('p', { class: 'ck-note' }, [el('strong', { text: UI.confidential }), ' ' + UI.optional]),
            el('p', {}, [el('a', { href: skipHref, class: 'ck-skip', text: BOOKING ? UI.skip_link : UI.skip_mail })])
        ]);
    }

    function go(i) {
        state.step = Math.min(Math.max(i, 0), D.steps.length - 1);
        state.done = false;
        save();
        render();
        var h = document.getElementById('ck-step-title');
        if (h) h.focus();
    }

    function showResult() {
        state.done = true;
        save();
        render();
        var h = document.getElementById('ck-result-title');
        if (h) h.focus();
    }

    // ---------- Darstellung: Ergebnis ----------
    /* Link, der etwas an die nächste Seite mitgibt. Mit Zeitstempel: booking.js und request-form.js übernehmen nur eine
       frische Übergabe, nicht eine liegengebliebene. */
    function handoff(link, key, data) {
        link.addEventListener('click', function () {
            var d = data();
            d.t = Date.now();
            try { window.sessionStorage.setItem(key, JSON.stringify(d)); } catch (e) { /* dann ohne Vorbelegung */ }
        });
        return link;
    }
    function toBooking(link) { return handoff(link, HANDOFF_KEY, function () { return { m: compactText() }; }); }
    function toRequest(link) {
        return handoff(link, REQUEST_KEY, function () { return { m: compactText(), mail: mailText(UI.request_greeting) }; });
    }

    function renderResult() {
        var r = evaluate();
        var status = el('p', { class: 'ck-status', role: 'status' });
        var box = el('section', { class: 'ck-result', 'aria-labelledby': 'ck-result-title' }, [
            el('h2', { id: 'ck-result-title', tabindex: '-1', text: UI.result_title })
        ]);

        box.appendChild(el('div', { class: 'ck-outcome' }, [
            el('p', { class: 'ck-outcome-name', text: r.name }), el('p', { text: r.text })
        ]));

        box.appendChild(el('h3', { text: UI.why_title }));
        var why = el('ul', { class: 'ck-reasons' });
        r.reasons.forEach(function (t) { why.appendChild(el('li', { text: t })); });
        box.appendChild(why);
        box.appendChild(el('p', { class: 'ck-muted', text: UI.estimate }));

        box.appendChild(el('h3', { text: UI.checklist_title }));
        var cl = el('ul', { class: 'ck-checklist' });
        r.checklist.forEach(function (c) { cl.appendChild(el('li', { text: c })); });
        box.appendChild(cl);

        // Aktionen
        box.appendChild(el('h3', { text: UI.actions_title }));
        var actions = el('div', { class: 'ck-actions' });
        // Hauptknopf je Ergebnis: „passt gut“ → Lösungstag anfragen, sonst Termin für das Erstgespräch
        var fits = r.key === 'fits';
        if (fits) actions.appendChild(toRequest(el('a', { class: 'button', href: REQUEST, text: UI.request })));
        else if (BOOKING) actions.appendChild(toBooking(el('a', { class: 'button', href: BOOKING, text: UI.book })));
        // Kurzfassung statt Volltext: lange mailto-Links schneiden manche Mailprogramme ab (Outlook ab ~2000 Zeichen)
        var mail = el('a', { class: fits || BOOKING ? 'ck-btn ck-secondary' : 'button',
            href: mailtoHref(mailText(UI.mail_greeting)), text: UI.mail });
        actions.appendChild(mail);
        var copy = el('button', { type: 'button', class: 'ck-btn ck-secondary', text: UI.copy });
        copy.addEventListener('click', function () {
            var text = fullText();
            var done = function () { announce(status, UI.copied); };
            var fail = function () { announce(status, UI.copy_failed); };
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fail);
            else fail();
        });
        var txt = el('button', { type: 'button', class: 'ck-btn ck-secondary', text: UI.download_text });
        txt.addEventListener('click', function () { download(fullText() + '\n', 'text/plain', 'txt'); });
        var html = el('button', { type: 'button', class: 'ck-btn ck-secondary', text: UI.download_html });
        html.addEventListener('click', function () { download(htmlDocument(), 'text/html', 'html'); });
        actions.appendChild(copy);
        actions.appendChild(txt);
        actions.appendChild(html);
        box.appendChild(actions);
        box.appendChild(status);
        // Zweiter Weg als Textzeile
        var call = el('a', { href: BOOKING || CALL, text: UI.call_link });
        box.appendChild(el('p', { class: 'ck-second' }, fits ? [UI.call_first + ' ', BOOKING ? toBooking(call) : call]
            : [UI.offer_first + ' ', el('a', { href: OFFER, text: UI.offer_link })]));
        box.appendChild(el('p', { class: 'ck-muted', text: (fits ? UI.request_note + ' ' : '') + (BOOKING ? UI.book_note + ' ' + UI.mail_note : UI.mail_only_note) }));

        // Alle Antworten
        var answers = el('details', { class: 'ck-answers' }, [el('summary', { text: UI.answers_title })]);
        D.steps.forEach(function (s) {
            var dl = el('dl');
            s.questions.forEach(function (q) {
                var t = answerText(q);
                dl.appendChild(el('dt', { text: q.label }));
                dl.appendChild(el('dd', { text: t ? t.s : UI.no_answer }));
            });
            answers.appendChild(el('h4', { text: s.title }));
            answers.appendChild(dl);
        });
        box.appendChild(answers);

        var restart = el('button', { type: 'button', class: 'ck-btn ck-secondary', text: UI.restart });
        restart.addEventListener('click', function () { go(0); });
        var clear = el('button', { type: 'button', class: 'ck-btn ck-link', text: UI.clear });
        clear.addEventListener('click', clearAll);
        box.appendChild(el('div', { class: 'ck-nav' }, [restart, clear]));
        return box;
    }

    function clearAll() {
        state = { answers: {}, texts: {}, step: 0, done: false };
        clearStore();
        render();
        announce(root.querySelector('.ck-cleared'), UI.cleared);
        var h = document.getElementById('ck-step-title');
        if (h) h.focus();
    }

    function render() {
        root.textContent = '';
        root.appendChild(intro());
        root.appendChild(el('p', { class: 'ck-cleared', role: 'status' }));
        root.appendChild(state.done ? renderResult() : renderStep());
        if (!state.done) {
            var clear = el('button', { type: 'button', class: 'ck-btn ck-link ck-clear', text: UI.clear });
            clear.addEventListener('click', clearAll);
            root.appendChild(clear);
        }
    }

    // Für Tests: Auswertung und Kurzfassung ohne Klicken abrufbar (verändert nichts).
    window.xomoxCheck = { evaluate: evaluate, compactText: compactText, fullText: fullText, state: function () { return state; } };

    // Ein unbrauchbarer Zwischenstand darf den Check nicht dauerhaft lahmlegen: dann neu beginnen
    try { render(); } catch (e) {
        state = { answers: {}, texts: {}, step: 0, done: false };
        clearStore();
        render();
    }
    root.hidden = false;
}());
