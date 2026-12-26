// プロンプト生成・尺計算・保存形式（ブラウザとNodeの両方で使える）
(function (root) {
  "use strict";

  const SCHEMA = "muse-prompt-builder/1";

  function uid() {
    return "c" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  }

  function num(v, d) {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  }

  function round1(n) { return Math.round(n * 10) / 10; }
  function fmtSec(n) { return (Math.round(n * 100) / 100).toFixed(n % 1 === 0 ? 1 : 2).replace(/\.?0+$/, (m) => m.includes(".") ? "" : m); }
  function sec(n) {
    const r = Math.round(n * 100) / 100;
    return Number.isInteger(r) ? r.toFixed(1) : String(r);
  }

  // 各カットの開始・終了フレームを計算
  function timing(project) {
    const fps = Math.max(1, num(project.fps, 24));
    const bpm = num(project.bpm, 0);
    let f = 0;
    return (project.cuts || []).map((c) => {
      const frames = Math.max(0, Math.round(num(c.duration, 0) * fps));
      const start = f;
      f += frames;
      const beats = bpm > 0 ? (frames / fps) * bpm / 60 : null;
      return { startFrame: start, endFrame: f, frames, startSec: start / fps, endSec: f / fps, beats };
    });
  }

  function totals(project) {
    const fps = Math.max(1, num(project.fps, 24));
    const t = timing(project);
    const frames = t.length ? t[t.length - 1].endFrame : 0;
    return { frames, seconds: frames / fps, cuts: t.length, target: num(project.duration, 0), targetFrames: Math.round(num(project.duration, 0) * fps) };
  }

  function beatsText(b) {
    if (b == null) return "";
    const r = Math.round(b * 10) / 10;
    return (Number.isInteger(r) ? String(r) : r.toFixed(1)) + "拍";
  }

  function clean(s) { return String(s == null ? "" : s).trim(); }
  function endDot(s) { s = clean(s); if (!s) return ""; return /[。！？!?]$/.test(s) ? s : s + "。"; }

  function buildPrompt(project) {
    const p = project;
    const fps = Math.max(1, num(p.fps, 24));
    const tot = totals(p);
    const lines = [];
    lines.push("[プロンプト]");
    let head = sec(tot.seconds) + "秒、" + clean(p.aspect) + "、" + fps + "fps、全" + tot.frames + "フレーム。";
    if (clean(p.style)) head += endDot(p.style);
    lines.push(head);
    if (num(p.bpm, 0) > 0) lines.push("BPM　" + num(p.bpm, 0));
    lines.push("企画名　" + clean(p.title));
    let theme = endDot(p.theme);
    if (clean(p.openExpr) || clean(p.closeExpr)) {
      theme += "冒頭の「" + clean(p.openExpr) + "」から、最後の「" + clean(p.closeExpr) + "」へ。";
    }
    if (theme) lines.push(theme);
    if (clean(p.ending)) lines.push("結び　" + endDot(p.ending));
    else if (clean(p.closeExpr) && num(p.holdFrames, 0) > 0) lines.push("結び　" + clean(p.closeExpr) + "を最後の" + num(p.holdFrames, 0) + "フレーム残す。");

    lines.push("");
    lines.push("[入力画像・キャラクター固定]");
    const imgs = p.images || [];
    if (imgs.length === 0) lines.push("参照画像　なし（文章の固定文だけでキャラクターをそろえる）");
    imgs.forEach((im, i) => {
      let s = "画像" + (i + 1) + "＝" + (clean(im.role) || clean(im.name) || "参照画像");
      if (clean(im.note)) s += " ／ " + clean(im.note);
      lines.push(s);
    });
    (p.characters || []).forEach((ch) => {
      lines.push((clean(ch.role) || "キャラクター") + "　" + clean(ch.name));
      if (clean(ch.personality)) lines.push("性格　" + clean(ch.personality));
      if (clean(ch.appearance)) lines.push("外見・衣装　" + clean(ch.appearance));
    });
    if (clean(p.common)) lines.push("全カット共通　" + clean(p.common));

    lines.push("");
    lines.push("[カット別指定]");
    const t = timing(p);
    (p.cuts || []).forEach((c, i) => {
      const tt = t[i];
      const no = String(i + 1).padStart(2, "0");
      let h = "CUT " + no + "（" + sec(tt.startSec) + "–" + sec(tt.endSec) + "秒／" + tt.startFrame + "–" + tt.endFrame + "フレーム";
      if (tt.beats != null) h += "／" + beatsText(tt.beats);
      h += "）" + clean(c.name);
      lines.push(h);
      if (clean(c.expression)) lines.push("表情　" + clean(c.expression));
      let mv = clean(c.motion);
      if (clean(c.marker)) mv += (mv ? "　" : "") + "目印：" + clean(c.marker);
      if (mv) lines.push("動き　" + mv);
      if (clean(c.camera)) lines.push("カメラ　" + clean(c.camera));
      if (clean(c.shot)) lines.push("画角　" + clean(c.shot));
      const snd = [clean(c.direction), clean(c.sound)].filter(Boolean).join("　");
      if (snd) lines.push("演出・音　" + snd);
    });
    return lines.join("\n");
  }

  // チェック表示
  function checks(project) {
    const out = [];
    const tot = totals(project);
    if (Math.abs(tot.frames - tot.targetFrames) > 0) {
      out.push({ level: "warn", text: "カット合計 " + sec(tot.seconds) + "秒 が全体尺 " + sec(tot.target) + "秒 と一致していません。" });
    } else {
      out.push({ level: "ok", text: "カット合計は全体尺 " + sec(tot.target) + "秒 と一致しています。" });
    }
    if (!(project.cuts || []).length) out.push({ level: "warn", text: "カットがありません。" });
    (project.cuts || []).forEach((c, i) => {
      const miss = [];
      if (!clean(c.name)) miss.push("カット名");
      if (!clean(c.expression)) miss.push("表情");
      if (!clean(c.motion)) miss.push("動き");
      if (!clean(c.camera)) miss.push("カメラ");
      if (num(c.duration, 0) <= 0) miss.push("尺");
      if (miss.length) out.push({ level: "warn", text: "CUT " + String(i + 1).padStart(2, "0") + " の " + miss.join("・") + " が空欄です。" });
    });
    if (tot.seconds > 30) out.push({ level: "info", text: "30秒を超えています。Museは1クリップ最長30秒とされるため、分割して生成する前提で確認してください。" });
    const bpm = num(project.bpm, 0);
    if (bpm > 0) {
      const t = timing(project);
      const off = t.filter((x, i) => i < t.length - 1 && Math.abs(x.beats % 1) > 0.05 && Math.abs((x.beats % 1) - 1) > 0.05);
      // 境界が拍に乗っているか（開始からの累積拍）
      let cum = 0; let bad = 0;
      t.forEach((x) => { cum += x.beats || 0; if (Math.abs(cum - Math.round(cum)) > 0.05) bad++; });
      if (bad) out.push({ level: "info", text: "カットの境目のうち " + bad + " か所が拍の区切りから外れています（「拍に合わせる」で調整できます）。" });
      void off;
    }
    return out;
  }

  // 合計尺を全体尺に合わせる（比率を保って伸縮し、フレーム単位で丸める）
  function fitDuration(project) {
    const fps = Math.max(1, num(project.fps, 24));
    const cuts = project.cuts || [];
    if (!cuts.length) return project;
    const target = Math.max(cuts.length, Math.round(num(project.duration, 0) * fps));
    const cur = cuts.map((c) => Math.max(1, Math.round(num(c.duration, 0) * fps)));
    const sum = cur.reduce((a, b) => a + b, 0);
    const scaled = cur.map((f) => Math.max(1, Math.floor(f * target / sum)));
    let diff = target - scaled.reduce((a, b) => a + b, 0);
    let i = scaled.length - 1;
    while (diff !== 0) {
      if (diff > 0) { scaled[i] += 1; diff--; }
      else if (scaled[i] > 1) { scaled[i] -= 1; diff++; }
      i = (i - 1 + scaled.length) % scaled.length;
    }
    cuts.forEach((c, k) => { c.duration = scaled[k] / fps; });
    return project;
  }

  // カット境界を拍（または半拍）に丸める。最後は全体尺に合わせる
  function snapBeats(project, half) {
    const fps = Math.max(1, num(project.fps, 24));
    const bpm = num(project.bpm, 0);
    const cuts = project.cuts || [];
    if (bpm <= 0 || !cuts.length) return project;
    const unit = (60 / bpm) * (half ? 0.5 : 1); // 秒
    const t = timing(project);
    const total = num(project.duration, 0) > 0 ? num(project.duration, 0) : t[t.length - 1].endSec;
    const bounds = [0];
    for (let i = 0; i < t.length - 1; i++) {
      let b = Math.round(t[i].endSec / unit) * unit;
      b = Math.max(bounds[i] + unit * 0.5, b);
      bounds.push(b);
    }
    bounds.push(total);
    for (let i = 0; i < cuts.length; i++) {
      const d = Math.max(1 / fps, bounds[i + 1] - bounds[i]);
      cuts[i].duration = Math.round(d * fps) / fps;
    }
    return project;
  }

  function exportJSON(state) {
    const copy = JSON.parse(JSON.stringify(state));
    (copy.project.images || []).forEach((im) => { delete im.dataUrl; });
    return JSON.stringify({ schema: SCHEMA, savedAt: new Date().toISOString(), ...copy }, null, 2);
  }

  function importJSON(text) {
    const obj = JSON.parse(text);
    const project = obj.project || obj;
    if (!project || typeof project !== "object" || !Array.isArray(project.cuts)) throw new Error("カット一覧が見つかりません。このアプリで保存したJSONを選んでください。");
    project.cuts.forEach((c) => { if (!c.id) c.id = uid(); c.duration = num(c.duration, 1); });
    project.characters = Array.isArray(project.characters) ? project.characters : [];
    project.images = Array.isArray(project.images) ? project.images : [];
    ["title", "aspect", "style", "theme", "openExpr", "closeExpr", "ending", "common"].forEach((k) => { project[k] = clean(project[k]); });
    project.fps = num(project.fps, 24);
    project.bpm = num(project.bpm, 0);
    project.duration = num(project.duration, 15);
    project.holdFrames = num(project.holdFrames, 0);
    return {
      project,
      manualText: typeof obj.manualText === "string" ? obj.manualText : null,
      mode: obj.mode === "manual" ? "manual" : "auto",
      sampleId: typeof obj.sampleId === "string" ? obj.sampleId : null,
    };
  }

  function revisionRequest(project, instruction, currentPrompt) {
    const tot = totals(project);
    return [
      "以下は動画生成（Muse向け・日本語）のプロンプト原稿です。修正指示に沿って直した全文を、同じ型（[プロンプト] → [入力画像・キャラクター固定] → [カット別指定]）のまま返してください。",
      "",
      "【修正指示】",
      clean(instruction) || "（ここに修正したい内容を書く）",
      "",
      "【守ってほしいこと】",
      "・指示されていない箇所は変えない。",
      "・キャラクターの外見・衣装の固定文は言い換えず、同じ言葉のまま使う。",
      "・カットの秒数とフレームの合計は、全体尺（" + sec(tot.seconds) + "秒／全" + tot.frames + "フレーム）と一致させる。",
      "・1カットにつき主な動作は1つ、カメラの動きも1つを基本にする。",
      "",
      "【現在の原稿】",
      currentPrompt,
    ].join("\n");
  }

  const api = { SCHEMA, uid, timing, totals, buildPrompt, checks, fitDuration, snapBeats, exportJSON, importJSON, revisionRequest, sec, beatsText };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PBCore = api;
})(typeof window !== "undefined" ? window : globalThis);
