/* Ein A4-Blatt als PDF und als Bild im Browser (US #352, nur Beispielrapport). Ohne Bibliothek: Das Blatt besteht aus Text in den
   Standardschriften jedes PDF-Programms (Helvetica) und aus Linien. Masse in Punkt (1/72 Zoll), Nullpunkt oben links.
   Aus derselben Liste von Elementen entstehen beide Fassungen, darum sehen sie gleich aus:
     { text, x, y, size, font: "r"|"b"|"i", color, rotate }   y = Grundlinie
     { path: [["M", x, y], ["L", x, y], ["C", x1, y1, x2, y2, x, y], ["Z"]], fill, stroke, width }
   color, fill, stroke = [r, g, b] von 0 bis 1. */
(function () {
    "use strict";

    var W = 595.28, H = 841.89;
    // Zeichenbreiten in 1/1000 der Schriftgrösse, Zeichen 32–255 in Windows-1252 (Helvetica und Helvetica-Bold)
    var REGULAR = [
        278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
        1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
        333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 0,
        556, 0, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0, 0, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 0, 500, 667,
        278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 549, 333, 333, 333, 576, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611,
        667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
        556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556, 556, 556, 556, 556, 556, 556, 549, 611, 556, 556, 556, 556, 500, 556, 500
    ];
    var BOLD = [
        278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
        975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
        333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 0,
        556, 0, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0, 0, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 0, 500, 667,
        278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 549, 333, 333, 333, 576, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611,
        722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
        556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278, 611, 611, 611, 611, 611, 611, 611, 549, 611, 611, 611, 611, 611, 556, 611, 556
    ];
    // Windows-1252, 0x80–0x9F; \u0000 = nicht belegt
    var HIGH = "\u20ac\u0000\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u0000\u017d\u0000" +
        "\u0000\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u0000\u017e\u0178";
    // Ohne Entsprechung in Windows-1252, aber gut lesbar zu ersetzen
    var SIMILAR = {
        "\u0141": "L", "\u0142": "l", "\u0110": "D", "\u0111": "d", "\u0131": "i", "\u0126": "H", "\u0127": "h", "\u1e9e": "SS",
        "\u2010": "-", "\u2011": "-", "\u2012": "\u2013", "\u2015": "\u2014", "\u2212": "\u2013", "\u2032": "'", "\u2033": "\"",
        "\u2192": "->", "\u2190": "<-", "\u2264": "<=", "\u2265": ">=", "\u2260": "<>", "\u2300": "\u00d8", "\u03a9": "Ohm", "\u2126": "Ohm", "\u03bc": "\u00b5",
        "\u2713": "x", "\u2714": "x", "\u00ad": "", "\u200b": ""
    };

    function code(ch) {
        var c = ch.charCodeAt(0);
        if (ch.length !== 1) return -1;
        if ((c >= 32 && c < 127) || (c >= 160 && c < 256 && c !== 173)) return c;
        var i = c ? HIGH.indexOf(ch) : -1;
        return i < 0 ? -1 : 128 + i;
    }

    // Nur noch darstellbare Zeichen: Verwandtes wird ersetzt, der Rest zu einem „?“. Ein Smiley verhindert so kein PDF.
    function clean(text) {
        var out = "";
        Array.from(String(text == null ? "" : text).normalize("NFC")).forEach(function (ch) {
            if (code(ch) >= 0) { out += ch; return; }
            if (Object.prototype.hasOwnProperty.call(SIMILAR, ch)) { out += SIMILAR[ch]; return; }
            if (/\s/.test(ch)) { out += " "; return; }
            // Zusatzzeichen von Emojis, Steuerzeichen, Richtungszeichen
            if (/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff]/.test(ch)) return;
            var base = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
            out += base && Array.from(base).every(function (c) { return code(c) >= 0; }) ? base : "\ufffd";
        });
        return out.replace(/\ufffd+/g, "?").replace(/ {2,}/g, " ").trim();
    }

    function width(text, size, font) {
        var table = font === "b" ? BOLD : REGULAR, sum = 0;
        for (var i = 0; i < text.length; i++) sum += table[code(text.charAt(i)) - 32];
        return sum * size / 1000;
    }

    // Zeilen, die in die Breite passen; Wörter ohne Leerzeichen werden getrennt, nie abgeschnitten.
    function wrap(text, size, font, max) {
        var lines = [];
        String(text == null ? "" : text).split(/\r\n|\r|\n/).forEach(function (part) {
            var line = "";
            clean(part).split(" ").forEach(function (word) {
                var next = line ? line + " " + word : word;
                if (width(next, size, font) <= max) { line = next; return; }
                if (line) lines.push(line);
                line = "";
                Array.from(word).forEach(function (ch) {
                    if (line && width(line + ch, size, font) > max) { lines.push(line); line = ""; }
                    line += ch;
                });
            });
            lines.push(line);
        });
        return lines;
    }

    function n(value) { return String(Math.round(value * 100) / 100); }
    function rgb(color) { return (color || [0, 0, 0]).map(n).join(" "); }

    function content(items) {
        return items.map(function (it) {
            if (it.path) {
                var d = it.path.map(function (p) {
                    if (p[0] === "Z") return "h";
                    var nums = [];
                    for (var i = 1; i < p.length; i += 2) nums.push(n(p[i]), n(H - p[i + 1]));
                    return nums.join(" ") + " " + { M: "m", L: "l", C: "c" }[p[0]];
                }).join("\n");
                return (it.fill ? rgb(it.fill) + " rg\n" : rgb(it.stroke) + " RG " + n(it.width || 1) + " w 1 J 1 j\n") + d + (it.fill ? "\nf" : "\nS");
            }
            if (!it.text) return "";
            var bytes = "";
            for (var i = 0; i < it.text.length; i++) {
                var ch = String.fromCharCode(code(it.text.charAt(i)));
                bytes += /[()\\]/.test(ch) ? "\\" + ch : ch;
            }
            var a = (it.rotate || 0) * Math.PI / 180, cos = Math.cos(a).toFixed(4), sin = Math.sin(a).toFixed(4);
            return "BT /" + { r: "F1", b: "F2", i: "F3" }[it.font || "r"] + " " + n(it.size) + " Tf " + rgb(it.color) + " rg " +
                cos + " " + sin + " " + (-sin) + " " + cos + " " + n(it.x) + " " + n(H - it.y) + " Tm (" + bytes + ") Tj ET";
        }).filter(Boolean).join("\n");
    }

    function utf16(text) {
        var hex = "FEFF";
        for (var i = 0; i < text.length; i++) hex += ("000" + text.charCodeAt(i).toString(16)).slice(-4).toUpperCase();
        return "<" + hex + ">";
    }

    function pdf(items, meta) {
        var stream = content(items);
        var font = function (name) {
            return "<< /Type /Font /Subtype /Type1 /BaseFont /" + name + " /Encoding /WinAnsiEncoding >>";
        };
        var objects = [
            "<< /Type /Catalog /Pages 2 0 R /Lang (" + meta.lang + ") /ViewerPreferences << /DisplayDocTitle true >> >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Contents 4 0 R " +
                "/Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> >> >>",
            "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
            font("Helvetica"), font("Helvetica-Bold"), font("Helvetica-Oblique"),
            "<< /Title " + utf16(meta.title) + " >>"
        ];
        var out = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n", offsets = [];
        objects.forEach(function (body, i) {
            offsets.push(out.length);
            out += (i + 1) + " 0 obj\n" + body + "\nendobj\n";
        });
        var start = out.length;
        out += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n" + offsets.map(function (o) {
            return ("000000000" + o).slice(-10) + " 00000 n \n";
        }).join("") + "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R /Info 8 0 R >>\nstartxref\n" + start + "\n%%EOF\n";
        // Jedes Zeichen in out ist genau ein Byte
        var bytes = new Uint8Array(out.length);
        for (var i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i);
        return new Blob([bytes], { type: "application/pdf" });
    }

    function svg(items, label) {
        var NS = "http://www.w3.org/2000/svg";
        var css = function (c) { return "rgb(" + (c || [0, 0, 0]).map(function (v) { return Math.round(v * 255); }).join(",") + ")"; };
        var root = document.createElementNS(NS, "svg");
        root.setAttribute("viewBox", "0 0 " + W + " " + H);
        root.setAttribute("role", "img");
        root.setAttribute("aria-label", label);
        items.forEach(function (it) {
            var el;
            if (it.path) {
                el = document.createElementNS(NS, "path");
                el.setAttribute("d", it.path.map(function (p) { return p[0] + p.slice(1).map(n).join(" "); }).join(""));
                el.setAttribute("fill", it.fill ? css(it.fill) : "none");
                if (!it.fill) {
                    el.setAttribute("stroke", css(it.stroke));
                    el.setAttribute("stroke-width", it.width || 1);
                    el.setAttribute("stroke-linecap", "round");
                    el.setAttribute("stroke-linejoin", "round");
                }
            } else if (it.text) {
                el = document.createElementNS(NS, "text");
                el.setAttribute("x", n(it.x));
                el.setAttribute("y", n(it.y));
                el.setAttribute("font-size", n(it.size));
                el.setAttribute("font-family", "Helvetica, Arial, sans-serif");
                if (it.font === "b") el.setAttribute("font-weight", "bold");
                if (it.font === "i") el.setAttribute("font-style", "italic");
                el.setAttribute("fill", css(it.color));
                // Ohne Helvetica auf dem Gerät (Android) stimmt so trotzdem die Breite
                el.setAttribute("textLength", n(width(it.text, it.size, it.font)));
                el.setAttribute("lengthAdjust", "spacingAndGlyphs");
                if (it.rotate) el.setAttribute("transform", "rotate(" + -it.rotate + " " + n(it.x) + " " + n(it.y) + ")");
                el.textContent = it.text;
            }
            if (el) root.appendChild(el);
        });
        return root;
    }

    window.xomoxSheet = { WIDTH: W, HEIGHT: H, clean: clean, width: width, wrap: wrap, pdf: pdf, svg: svg };
})();
