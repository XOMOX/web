/* Vorab-Check / Selbsteinschätzung für xomox.swiss (US #304).
   - Fragen, Regeln und alle Texte kommen aus <script id="ck-data"> (content/check/questions.<lang>.json,
     beim Build von pelicanconf.py geprüft). Hier stehen keine Frage- oder Ergebnistexte.
   - Läuft nur im Browser: keine Anfrage an einen Server. Antworten verlassen den Browser nur, wenn die Person
     bucht (Nachricht wird über sessionStorage an die Terminbuchung übergeben) oder selbst eine E-Mail schickt.
   - Zwischenstand nur als Komfort in localStorage; ist der Speicher gesperrt, läuft der Check trotzdem.
   Regeln: "when" = {Frage: [Werte]}; "?" = keine Angabe (auch: Frage ausgeblendet), "*" = irgendeine Angabe;
   alle Fragen müssen passen, mit "any": true genügt eine. Die erste passende Regel gewinnt. */
(function () {
    'use strict';

    var root = document.getElementById('ck');
    var dataEl = document.getElementById('ck-data');
    if (!root || !dataEl) return;
    var D = JSON.parse(dataEl.textContent);
    var UI = D.ui;
    var LANG = document.documentElement.lang || 'de';
    var STORE_KEY = 'xomox-check-v1-' + LANG;
    var HANDOFF_KEY = 'xomox-booking-message';  // liest booking.js (Feld „Nachricht“)
    var MSG_MAX = 2000;                          // Grenze der Buchungs-API für die Nachricht
    var BOOKING = root.getAttribute('data-booking');
    var EMAIL = root.getAttribute('data-email');

    var questions = {};
    D.steps.forEach(function (s) { s.questions.forEach(function (q) { questions[q.id] = q; }); });

    var state = load() || { answers: {}, texts: {}, step: 0, done: false };

    // ---------- Speicher (nur Komfort) ----------
    function load() {
        try {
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
    function visible(q) { return !q.when || matches({ when: q.when }); }

    /* Antwort einer Frage oder null (keine Angabe oder ausgeblendet). */
    function answerOf(qid) {
        var q = questions[qid];
        if (!q || (q.when && !visible(q))) return null;
        var a = state.answers[qid];
        if (q.type === 'text') return (typeof a === 'string' && a.trim()) ? a.trim() : null;
        if (q.type === 'multi') return (Array.isArray(a) && a.length) ? a : null;
        return (typeof a === 'string' && a) ? a : null;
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
    function firstMatch(rules) {
        for (var i = 0; i < rules.length; i++) if (matches(rules[i])) return rules[i];
        return null;
    }

    function evaluate() {
        var lights = D.lights.map(function (l) {
            var r = firstMatch(l.rules) || l['default'];
            return { title: l.title, color: r.color, text: r.text };
        });
        var tr = firstMatch(D.tier.rules);
        var tierKey = tr ? tr.tier : D.tier['default'];
        var entry = firstMatch(D.entry.rules);
        var checklist = D.checklist.filter(function (c) { return !c.when || matches(c); }).map(function (c) { return c.text; });
        return {
            lights: lights,
            tierKey: tierKey,
            tier: D.tier.tiers[tierKey],
            unsure: tierKey !== 'open' && matches(D.tier.unsure) ? D.tier.unsure.text : '',
            entry: entry ? entry.text : '',
            checklist: checklist
        };
    }

    /* Antwort als Text; maxLen kürzt Freitexte (für die Buchungsnachricht). */
    function answerText(q, maxLen) {
        var a = answerOf(q.id);
        if (a === null) return null;
        var cut = function (s) {
            s = String(s).replace(/\s+/g, ' ').trim();
            return (maxLen && s.length > maxLen) ? { s: s.slice(0, maxLen - 1).trim() + '…', cut: true } : { s: s, cut: false };
        };
        var parts = [], truncated = false;
        (Array.isArray(a) ? a : [a]).forEach(function (v) {
            if (q.type === 'text') { var c = cut(v); parts.push(c.s); truncated = truncated || c.cut; return; }
            var o = optionOf(q, v);
            var label = o ? o.label : v;
            var extra = o && o.extra ? (state.texts[q.id + ':' + v] || '').trim() : '';
            if (extra) { var c2 = cut(extra); label += ': ' + c2.s; truncated = truncated || c2.cut; }
            parts.push(label);
        });
        return { s: parts.join(', '), cut: truncated };
    }

    function colorName(c) { return UI['color_' + c]; }

    /* Statusmeldung in einer role="status"-Region – leicht verzögert, damit Screenreader sie ansagen. */
    function announce(region, text) {
        if (!region) return;
        region.textContent = '';
        setTimeout(function () { region.textContent = text; }, 100);
    }

    // ---------- Texte für Mail, Kopieren, Download, Buchung ----------
    function fullText() {
        var r = evaluate(), lines = [UI.result_title, ''];
        lines.push(UI.tier_title + ': ' + r.tier.name + (r.tier.price ? ' (' + r.tier.price + ')' : ''));
        lines.push(r.tier.text);
        if (r.unsure) lines.push(r.unsure);
        lines.push(D.tier.price_note, '');
        lines.push(UI.lights_title + ':');
        r.lights.forEach(function (l) { lines.push('- ' + l.title + ': ' + colorName(l.color) + ' – ' + l.text); });
        if (r.entry) lines.push('', UI.entry_title + ': ' + r.entry);
        lines.push('', UI.checklist_title + ':');
        r.checklist.forEach(function (c) { lines.push('- ' + c); });
        lines.push('', UI.answers_title + ':');
        D.steps.forEach(function (s) {
            lines.push('', s.title);
            s.questions.forEach(function (q) {
                if (!visible(q)) return;
                var t = answerText(q);
                lines.push(q.id + ' ' + q.label + ' ' + (t ? t.s : UI.no_answer));
            });
        });
        return lines.join('\n');
    }

    /* Kurzfassung für das Feld „Nachricht“ der Terminbuchung – immer unter MSG_MAX Zeichen. */
    function compactText() {
        var r = evaluate();
        var head = [UI.summary_head + ' – ' + UI.tier_title + ': ' + r.tier.name,
            r.lights.map(function (l) { return l.title + ' ' + colorName(l.color); }).join(' · ')];
        var limits = [200, 120, 80, 50, 30];
        for (var i = 0; i < limits.length; i++) {
            var cut = false, lines = head.slice();
            D.steps.forEach(function (s) {
                s.questions.forEach(function (q) {
                    var t = answerText(q, limits[i]);
                    if (!t) return;
                    cut = cut || t.cut;
                    lines.push(q.id + ' ' + q.short + ': ' + t.s);
                });
            });
            if (cut) lines.push(UI.truncated);
            var text = lines.join('\n');
            if (text.length < MSG_MAX) return text;
        }
        // Notbremse: Zeilen abschneiden
        return text.slice(0, MSG_MAX - UI.truncated.length - 3).replace(/\n[^\n]*$/, '') + '\n' + UI.truncated;
    }

    function htmlDocument() {
        var r = evaluate();
        var h = ['<!DOCTYPE html><html lang="' + esc(LANG) + '"><head><meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width, initial-scale=1">',
            '<title>' + esc(UI.title_mail) + '</title>',
            '<style>body{font-family:system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;line-height:1.5;color:#1d1d1f}',
            'dt{font-weight:600;margin-top:.75rem}dd{margin:0}h2{margin-top:2rem}</style></head><body>',
            '<h1>' + esc(UI.result_title) + '</h1>',
            '<p><strong>' + esc(UI.tier_title) + ': ' + esc(r.tier.name) + '</strong>' + (r.tier.price ? ' – ' + esc(r.tier.price) : '') + '<br>' + esc(r.tier.text) + '</p>'];
        if (r.unsure) h.push('<p>' + esc(r.unsure) + '</p>');
        h.push('<p>' + esc(D.tier.price_note) + '</p>', '<h2>' + esc(UI.lights_title) + '</h2><ul>');
        r.lights.forEach(function (l) { h.push('<li><strong>' + esc(l.title) + ': ' + esc(colorName(l.color)) + '</strong> – ' + esc(l.text) + '</li>'); });
        h.push('</ul>');
        if (r.entry) h.push('<h2>' + esc(UI.entry_title) + '</h2><p>' + esc(r.entry) + '</p>');
        h.push('<h2>' + esc(UI.checklist_title) + '</h2><ul>');
        r.checklist.forEach(function (c) { h.push('<li>' + esc(c) + '</li>'); });
        h.push('</ul><h2>' + esc(UI.answers_title) + '</h2>');
        D.steps.forEach(function (s) {
            h.push('<h3>' + esc(s.title) + '</h3><dl>');
            s.questions.forEach(function (q) {
                if (!visible(q)) return;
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
                // Zusatzfelder und abhängige Fragen nachziehen, ohne den Fokus zu verlieren
                list.querySelectorAll('.ck-extra').forEach(function (x) {
                    x.hidden = !x.previousElementSibling.querySelector('input').checked;
                });
                refreshDependents();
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
                refreshDependents();
                var first = list.querySelector('input');
                if (first) first.focus();
            });
            list.addEventListener('change', function () { reset.hidden = false; });
            fs.appendChild(reset);
        }
        return fs;
    }

    function refreshDependents() {
        root.querySelectorAll('[data-qid]').forEach(function (wrap) {
            wrap.hidden = !visible(questions[wrap.getAttribute('data-qid')]);
        });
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
            var wrap = el('div', { 'data-qid': q.id, hidden: !visible(q) }, [renderQuestion(q)]);
            qs.appendChild(wrap);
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
        var skipHref = BOOKING || ('mailto:' + EMAIL + '?subject=' + encodeURIComponent(UI.title_mail));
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
    function renderResult() {
        var r = evaluate();
        var status = el('p', { class: 'ck-status', role: 'status' });
        var box = el('section', { class: 'ck-result', 'aria-labelledby': 'ck-result-title' }, [
            el('h2', { id: 'ck-result-title', tabindex: '-1', text: UI.result_title })
        ]);

        var tier = el('div', { class: 'ck-tier ck-tier-' + r.tierKey }, [
            el('p', { class: 'ck-tier-label', text: UI.tier_title }),
            el('p', { class: 'ck-tier-name', text: r.tier.name }),
            r.tier.price ? el('p', { class: 'ck-tier-price', text: r.tier.price }) : null,
            el('p', { text: r.tier.text }),
            r.unsure ? el('p', { class: 'ck-unsure', text: r.unsure }) : null,
            el('p', { class: 'ck-muted', text: D.tier.price_note })
        ]);
        box.appendChild(tier);

        box.appendChild(el('h3', { text: UI.lights_title }));
        var ul = el('ul', { class: 'ck-lights' });
        r.lights.forEach(function (l) {
            ul.appendChild(el('li', { class: 'ck-light ck-' + l.color }, [
                el('span', { class: 'ck-dot', 'aria-hidden': 'true' }),
                el('div', {}, [el('strong', { text: l.title }), ' ', el('span', { class: 'ck-color', text: '(' + colorName(l.color) + ')' }),
                    el('p', { text: l.text })])
            ]));
        });
        box.appendChild(ul);

        if (r.entry) box.appendChild(el('div', {}, [el('h3', { text: UI.entry_title }), el('p', { text: r.entry })]));

        box.appendChild(el('h3', { text: UI.checklist_title }));
        var cl = el('ul', { class: 'ck-checklist' });
        r.checklist.forEach(function (c) { cl.appendChild(el('li', { text: c })); });
        box.appendChild(cl);

        // Aktionen
        box.appendChild(el('h3', { text: UI.actions_title }));
        var actions = el('div', { class: 'ck-actions' });
        if (BOOKING) {
            var book = el('a', { class: 'button', href: BOOKING, text: UI.book });
            book.addEventListener('click', function () {
                // mit Zeitstempel: booking.js übernimmt nur eine frische Übergabe (nicht eine liegengebliebene)
                try { window.sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ t: Date.now(), m: compactText() })); } catch (e) { /* dann ohne Vorbelegung */ }
            });
            actions.appendChild(book);
        }
        // Kurzfassung statt Volltext: lange mailto-Links schneiden manche Mailprogramme ab (Outlook ab ~2000 Zeichen)
        var mail = el('a', { class: BOOKING ? 'ck-btn ck-secondary' : 'button',
            href: mailtoHref(UI.mail_greeting + '\n' + compactText() + '\n\n' + UI.mail_attach + '\n' + UI.mail_closing), text: UI.mail });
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
        box.appendChild(el('p', { class: 'ck-muted', text: (BOOKING ? UI.book_note + ' ' : '') + UI.mail_note }));

        // Alle Antworten
        var answers = el('details', { class: 'ck-answers' }, [el('summary', { text: UI.answers_title })]);
        D.steps.forEach(function (s) {
            var dl = el('dl');
            s.questions.forEach(function (q) {
                if (!visible(q)) return;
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

    render();
    root.hidden = false;
}());
