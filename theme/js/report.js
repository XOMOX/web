/* Beispielrapport (US #352): ausgefülltes Formular einer erfundenen Firma, Unterschrift mit Finger, Maus oder als Name, fertiges Blatt als
   Bild und PDF. Alles nur im Browser: keine Anfrage, keine Cookies, kein localStorage/sessionStorage. Das Blatt zeichnet sheet.js. */
(function () {
    "use strict";

    var root = document.getElementById("rp");
    var data = document.getElementById("rp-data");
    if (!root || !data || !window.xomoxSheet) return;
    var T = JSON.parse(data.textContent), sheet = window.xomoxSheet;
    var $ = function (id) { return document.getElementById("rp-" + id); };
    var form = $("form"), pad = $("pad"), pen = pad.getContext("2d");
    var error = $("error"), result = $("result"), paper = $("paper"), share = $("share");
    var RATIO = 0.4;           // Höhe des Unterschriftsfelds je Breite, wie in report.css
    var MIN_INK = 0.05;        // so lang muss der Strich sein (Anteil der Breite) – ein Antippen ist keine Unterschrift
    var strokes = [], typed = false, current = null, url = null, file = null;

    /* ---------- Unterschrift: Punkte als Anteil der Feldbreite, darum unabhängig von Bildschirm und Drehung ---------- */

    function ink() {
        return strokes.reduce(function (sum, s) {
            for (var i = 1; i < s.length; i++) sum += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
            return sum;
        }, 0);
    }

    function signer() { return sheet.clean($("signer").value); }

    function signed() { return typed ? !!signer() : ink() >= MIN_INK; }

    function draw() {
        var w = pad.clientWidth, scale = window.devicePixelRatio || 1;
        if (!w) return;
        if (pad.width !== Math.round(w * scale)) {
            pad.width = Math.round(w * scale);
            pad.height = Math.round(w * RATIO * scale);
        }
        pen.setTransform(scale, 0, 0, scale, 0, 0);
        pen.clearRect(0, 0, w, w * RATIO);
        pen.strokeStyle = pen.fillStyle = "#14205a";
        pen.lineWidth = Math.max(2, w * 0.006);
        pen.lineCap = pen.lineJoin = "round";
        if (typed) {
            var name = signer(), size = Math.min(w * 0.09, w * 0.9 / Math.max(1, sheet.width(name, 1, "i")));
            pen.font = "italic " + size + "px Helvetica, Arial, sans-serif";
            pen.fillText(name, w * 0.05, w * RATIO * 0.6, w * 0.9);
        }
        strokes.forEach(function (s) {
            pen.beginPath();
            pen.moveTo(s[0][0] * w, s[0][1] * w);
            s.forEach(function (p) { pen.lineTo(p[0] * w, p[1] * w); });
            pen.stroke();
        });
        $("placeholder").hidden = typed || strokes.length > 0;
        pad.setAttribute("aria-label", T.pad + ": " + (typed ? signer() || T.pad_empty : strokes.length ? T.pad_signed : T.pad_empty));
    }

    // Für Screenreader: Die Zeichenfläche selbst sagt nichts
    function say(text) { $("status").textContent = text; }

    function point(e) {
        var box = pad.getBoundingClientRect();
        return [Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
                Math.min(RATIO, Math.max(0, (e.clientY - box.top) / box.width))];
    }

    pad.addEventListener("pointerdown", function (e) {
        if (!e.isPrimary || e.button > 0) return;
        e.preventDefault();
        try { pad.setPointerCapture(e.pointerId); } catch (ignore) { /* Zeiger schon weg */ }
        typed = false;
        current = [point(e)];
        strokes.push(current);
        changed();
        draw();
    });
    pad.addEventListener("pointermove", function (e) {
        if (!current || !e.isPrimary) return;
        var all = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        (all.length ? all : [e]).forEach(function (ev) {
            var p = point(ev), last = current[current.length - 1];
            if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.003) current.push(p);
        });
        draw();
    });
    ["pointerup", "pointercancel"].forEach(function (name) {
        pad.addEventListener(name, function (e) {
            if (!e.isPrimary) return;
            current = null;
            if (signed()) clearError();
        });
    });
    // Ältere Safari-Fassungen scrollen trotz touch-action: none
    pad.addEventListener("touchstart", function (e) { e.preventDefault(); }, { passive: false });
    window.addEventListener("resize", draw);

    function clearSignature() {
        strokes = [];
        current = null;
        typed = false;
        changed();
        draw();
    }

    $("clear").addEventListener("click", function () {
        clearSignature();
        say(T.cleared);
    });
    $("type").addEventListener("click", function () {
        if (!signer()) {
            fail(T.error_name, $("signer"));
            return;
        }
        strokes = [];
        typed = true;
        changed();
        draw();
        say(T.pad + ": " + signer());
    });

    /* ---------- Formular ---------- */

    function value(id) { return sheet.clean($(id).value); }

    function minutes(id) {
        var m = /^(\d\d):(\d\d)/.exec($(id).value);
        return m ? Number(m[1]) * 60 + Number(m[2]) : null;
    }

    // Pause in Minuten, leer = 0; null = unbrauchbar
    function pause() {
        var v = Number($("break").value);
        return $("break").validity.valid && v >= 0 && v <= 600 ? Math.round(v) : null;
    }

    // Arbeitszeit in Minuten; über Mitternacht erlaubt. null = Angaben fehlen oder ergeben nichts.
    function worked() {
        var from = minutes("from"), to = minutes("to");
        if (from === null || to === null || from === to || pause() === null) return null;
        var total = (to - from + 1440) % 1440 - pause();
        return total > 0 ? total : null;
    }

    function hours() {
        var total = worked();
        return total === null ? "–" : (total / 60).toFixed(2) + " " + T.hours;
    }

    function date() {
        var m = /^(\d{4,6})-(\d\d)-(\d\d)$/.exec($("date").value);
        if (!m) return "–";
        return T.lang === "en" ? Number(m[3]) + " " + T.months[Number(m[2]) - 1] + " " + m[1] : m[3] + "." + m[2] + "." + m[1];
    }

    function today() {
        var d = new Date(), two = function (v) { return ("0" + v).slice(-2); };
        return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
    }

    // Mit Feld steht die Meldung direkt darunter – sonst verdeckt sie die Tastatur des Handys – und der Cursor im Feld
    function fail(text, field) {
        if (field) {
            field.parentNode.appendChild(error);
            field.setAttribute("aria-invalid", "true");
            field.setAttribute("aria-describedby", error.id);
            field.focus({ preventScroll: true });
        } else {
            form.insertBefore(error, form.querySelector("button[type=submit]"));
        }
        error.textContent = text;
        error.hidden = false;
        error.scrollIntoView({ block: "center" });
    }

    function clearError() {
        error.hidden = true;
        $("signer").removeAttribute("aria-invalid");
        $("signer").removeAttribute("aria-describedby");
    }

    // Jede Änderung macht das fertige Blatt ungültig
    function changed() {
        clearError();
        say("");
        $("total").textContent = hours();
        if (!result.hidden) {
            result.hidden = true;
            paper.textContent = "";
        }
    }

    form.addEventListener("input", function (e) {
        changed();
        if (typed && e.target === $("signer")) draw();
    });

    /* ---------- Blatt ---------- */

    var TEAL = [0.09, 0.36, 0.42], INK = [0.11, 0.11, 0.12], GREY = [0.4, 0.42, 0.45], LINE = [0.78, 0.82, 0.84];
    var LEFT = 48, RIGHT = sheet.WIDTH - 48, WIDE = RIGHT - LEFT;

    function rule(y, color, thick) {
        return { path: [["M", LEFT, y], ["L", RIGHT, y]], stroke: color || LINE, width: thick || 0.6 };
    }

    // Tropfen, Spitze oben
    function drop(x, y, h) {
        var r = h * 0.36;
        return { fill: TEAL, path: [["M", x, y], ["C", x + r * 0.5, y + h * 0.32, x + r, y + h * 0.45, x + r, y + h - r],
            ["C", x + r, y + h - r * 0.45, x + r * 0.55, y + h, x, y + h], ["C", x - r * 0.55, y + h, x - r, y + h - r * 0.45, x - r, y + h - r],
            ["C", x - r, y + h * 0.45, x - r * 0.5, y + h * 0.32, x, y], ["Z"]] };
    }

    function text(str, x, y, size, font, color) {
        return { text: sheet.clean(str), x: x, y: y, size: size, font: font || "r", color: color || INK };
    }

    function rightText(str, y, size, font, color) {
        var s = sheet.clean(str);
        return text(s, RIGHT - sheet.width(s, size, font), y, size, font, color);
    }

    // Angaben zwischen Titel und Unterschrift bei einer Schriftgrösse; gibt Elemente und Endhöhe zurück
    function body(size, oneLine) {
        var items = [], y = 172, lead = size * 1.35, label = size * 0.8;
        function block(str, x, top, max, font) {
            var lines = sheet.wrap(oneLine ? String(str).replace(/[\r\n]+/g, " ") : str, size, font || "r", max);
            lines.forEach(function (line, i) { items.push(text(line, x, top + i * lead, size, font)); });
            return top + Math.max(1, lines.length) * lead;
        }
        function pairs(cells) {
            var w = WIDE / cells.length, end = y;
            cells.forEach(function (c, i) {
                items.push(text(c[0], LEFT + i * w, y, label, "r", GREY));
                end = Math.max(end, block(c[1] || "–", LEFT + i * w, y + lead, w - 14, c[2]));
            });
            y = end + lead * 0.55;
        }
        function heading(str) {
            y += lead * 0.3;
            items.push(rule(y - lead));
            items.push(text(str, LEFT, y + lead * 0.2, size, "b", TEAL));
            y += lead * 1.35;
        }
        pairs([[T.job, value("job"), "b"], [T.customer, value("customer")]]);
        pairs([[T.date, date()], [T.worker, value("worker")]]);
        heading(T.time);
        pairs([[T.from, value("from")], [T.to, value("to")], [T.break_short, pause() === null ? "–" : pause() + " " + T.minutes], [T.total, hours(), "b"]]);
        heading(T.work);
        y = block($("work").value.trim() || "–", LEFT, y, WIDE) + lead * 0.55;
        heading(T.material);
        var rows = 0;
        T.material_rows.forEach(function (_, i) {
            var amount = value("amount-" + i), what = value("item-" + i);
            if (!amount && !what) return;
            rows++;
            y = Math.max(block(amount || "–", LEFT, y, 82), block(what || "–", LEFT + 92, y, WIDE - 92));
        });
        if (!rows) y = block("–", LEFT, y, WIDE);
        return { items: items, end: y };
    }

    function compose() {
        var top = 668, size = 10.5, part = body(size);   // top = Beginn des Unterschriftsblocks
        while (part.end > top - 12 && size > 5.5) part = body(size -= 0.5);
        // Nur noch mit sehr vielen Zeilenumbrüchen möglich
        if (part.end > top - 12) {
            part = body(size = 10.5, true);
            while (part.end > top - 12 && size > 5.5) part = body(size -= 0.5, true);
        }
        var mark = T.sample, markSize = 104, angle = 52, a = angle * Math.PI / 180, half = sheet.width(mark, markSize, "b") / 2;
        var items = [
            { text: mark, x: sheet.WIDTH / 2 - half * Math.cos(a) + 30, y: sheet.HEIGHT / 2 + half * Math.sin(a) + 20, size: markSize, font: "b",
              color: [0.93, 0.94, 0.95], rotate: angle },
            { path: [["M", 0, 0], ["L", sheet.WIDTH, 0], ["L", sheet.WIDTH, 10], ["L", 0, 10], ["Z"]], fill: TEAL },
            drop(LEFT + 13, 34, 38),
            text(T.firm, LEFT + 38, 55, 16, "b", TEAL),
            text(T.firm_line, LEFT + 38, 70, 9, "r", GREY),
            text(T.title, LEFT, 122, 22, "b"),
            rightText(T.number, 122, 11, "r", GREY),
            rule(136, TEAL, 1.4)
        ].concat(part.items);
        var boxW = 230, x = LEFT, line = top + boxW * RATIO;
        items.push(rule(top - 6));
        items.push(text(T.signature, LEFT, top + 8, 8.4, "r", GREY));
        if (typed) {
            var name = signer(), s = Math.min(20, boxW * 20 / Math.max(boxW, sheet.width(name, 20, "i")));
            items.push(text(name, x, line - 14, s, "i", [0.08, 0.13, 0.35]));
        }
        strokes.forEach(function (st) {
            var pts = st.length > 1 ? st : [st[0], st[0]];
            items.push({ stroke: [0.08, 0.13, 0.35], width: 1.4,
                path: pts.map(function (p, i) { return [i ? "L" : "M", x + p[0] * boxW, top + p[1] * boxW]; }) });
        });
        items.push({ path: [["M", x, line], ["L", x + boxW, line]], stroke: INK, width: 0.6 });
        var under = sheet.wrap([signer(), date()].filter(Boolean).join(", "), 9, "r", WIDE);
        under.forEach(function (l, i) { items.push(text(l, x, line + 12 + i * 11, 9)); });
        items.push(rule(798));
        items.push(text(T.footer, LEFT, 811, 8, "r", GREY));
        return items;
    }

    form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (!signed()) {
            if (typed) fail(T.error_name, $("signer")); else fail(T.error_signature);
            return;
        }
        try {
            var items = compose(), day = $("date").value || today();
            var blob = sheet.pdf(items, { lang: T.lang, title: T.pdf_title });
            var name = T.file_name + "-" + day + ".pdf";
            if (url) URL.revokeObjectURL(url);
            url = URL.createObjectURL(blob);
            file = typeof File === "function" ? new File([blob], name, { type: "application/pdf" }) : null;
            $("open").href = $("download").href = url;
            $("download").setAttribute("download", name);
            share.hidden = !(file && navigator.canShare && navigator.canShare({ files: [file] }));
            paper.textContent = "";
            paper.appendChild(sheet.svg(items, T.preview));
        } catch (err) {
            fail(T.error_pdf);
            return;
        }
        clearError();
        result.hidden = false;
        $("result-title").focus({ preventScroll: true });
        result.scrollIntoView({ block: "start" });
    });

    share.addEventListener("click", function () {
        // Abbrechen im Teilen-Menü ist kein Fehler
        navigator.share({ files: [file] }).catch(function () {});
    });

    function restart() {
        form.reset();
        $("date").value = today();
        clearSignature();
        if (url) URL.revokeObjectURL(url);
        url = file = null;
    }

    $("restart").addEventListener("click", function () {
        restart();
        root.scrollIntoView({ block: "start" });
        $("title").focus({ preventScroll: true });
    });

    root.hidden = false;
    restart();   // auch gegen Eingaben, die der Browser nach dem Neuladen wieder einsetzt
})();
