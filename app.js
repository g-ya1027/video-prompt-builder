/* 動画プロンプト構築アプリ（試作）— ブラウザ単体で動作。外部送信なし */
(function () {
  "use strict";
  const C = window.PBCore;
  const SAMPLES = window.PBSamples;
  const LS_KEY = "muse-prompt-builder-v1";
  const $ = (id) => document.getElementById(id);

  let state = null; // { project, manualText, mode, sampleId }
  let selected = 0;
  let selectedImg = 0;
  const undoStack = [];
  const sessionImages = {}; // ファイル名 -> dataURL（このセッション中だけ）

  const clone = (o) => JSON.parse(JSON.stringify(o));

  function loadSample(id) {
    const s = SAMPLES.find((x) => x.id === id) || SAMPLES[0];
    return { project: clone(s.project), manualText: null, mode: "auto", sampleId: s.id };
  }

  function pushUndo() {
    undoStack.push(clone(state));
    if (undoStack.length > 50) undoStack.shift();
  }

  let saveTimer = null;
  function autosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        const data = clone(state);
        (data.project.images || []).forEach((im) => { if (im.dataUrl && im.dataUrl.length < 400000) sessionImages[im.name] = im.dataUrl; delete im.dataUrl; });
        localStorage.setItem(LS_KEY, JSON.stringify(data));
        $("saveState").textContent = "自動保存：" + new Date().toLocaleTimeString("ja-JP");
      } catch (e) {
        $("saveState").textContent = "自動保存できませんでした";
      }
    }, 250);
  }

  function restore() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      const st = C.importJSON(raw);
      return st;
    } catch (e) { return null; }
  }

  function imgSrc(im) {
    if (!im) return "";
    return im.dataUrl || sessionImages[im.name] || im.src || "";
  }

  function toast(msg) {
    $("toast").textContent = msg;
    setTimeout(() => { if ($("toast").textContent === msg) $("toast").textContent = ""; }, 2500);
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (_) {}
      ta.remove();
      toast(ok ? okMsg : "コピーできませんでした。文章を選択してコピーしてください。");
    }
  }

  function download(filename, text, type) {
    const blob = new Blob([text], { type: type || "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function safeName(s) { return (s || "prompt").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60); }

  // ---------- 左カラム ----------
  const PFIELDS = { f_title: "title", f_aspect: "aspect", f_fps: "fps", f_bpm: "bpm", f_bpm2: "bpm", f_duration: "duration",
    f_style: "style", f_style2: "style", f_theme: "theme", f_openExpr: "openExpr", f_closeExpr: "closeExpr",
    f_ending: "ending", f_ending2: "ending", f_holdFrames: "holdFrames", f_common: "common", f_common2: "common" };
  const NUMS = new Set(["fps", "bpm", "duration", "holdFrames"]);

  Object.keys(PFIELDS).forEach((id) => {
    $(id).addEventListener("input", () => {
      const k = PFIELDS[id];
      let v = $(id).value;
      if (NUMS.has(k)) v = v === "" ? 0 : Number(v);
      state.project[k] = v;
      render({ keepFocus: id });
    });
  });

  $("presets").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-sec]");
    if (!b) return;
    pushUndo();
    state.project.duration = Number(b.dataset.sec);
    render();
  });

  function renderChars() {
    const box = $("charList");
    box.innerHTML = "";
    (state.project.characters || []).forEach((ch, i) => {
      const d = document.createElement("div");
      d.className = "char";
      d.innerHTML = '<button class="icon del" title="このキャラを削除">✕</button>' +
        '<div class="row2"><label class="field">キャラ名<input type="text" data-k="name"></label><label class="field">配役<input type="text" data-k="role" placeholder="主役・相手役など"></label></div>' +
        '<label class="field">性格・ギャップ<textarea rows="2" data-k="personality"></textarea></label>' +
        '<label class="field">外見と衣装の固定<textarea rows="3" data-k="appearance"></textarea></label>';
      d.querySelectorAll("[data-k]").forEach((el) => {
        el.value = ch[el.dataset.k] || "";
        el.addEventListener("input", () => { ch[el.dataset.k] = el.value; renderDraftOnly(); autosave(); });
      });
      d.querySelector(".del").addEventListener("click", () => { pushUndo(); state.project.characters.splice(i, 1); render(); });
      box.appendChild(d);
    });
  }

  $("btnAddChar").addEventListener("click", () => {
    pushUndo();
    state.project.characters.push({ name: "", role: state.project.characters.length ? "相手役" : "主役", personality: "", appearance: "" });
    render();
  });

  function addImageFiles(files) {
    const list = Array.from(files || []).filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type));
    if (!list.length) return;
    pushUndo();
    let pending = list.length;
    list.forEach((f) => {
      const r = new FileReader();
      r.onload = () => {
        state.project.images.push({ name: f.name, dataUrl: r.result, role: "", note: "" });
        if (--pending === 0) { selectedImg = state.project.images.length - 1; render(); }
      };
      r.readAsDataURL(f);
    });
  }
  $("btnAddImg").addEventListener("click", () => $("fileImg").click());
  $("fileImg").addEventListener("change", (e) => { addImageFiles(e.target.files); e.target.value = ""; });
  ["dragover", "dragenter"].forEach((ev) => $("dropZone").addEventListener(ev, (e) => { e.preventDefault(); $("dropZone").classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => $("dropZone").addEventListener(ev, (e) => { e.preventDefault(); $("dropZone").classList.remove("over"); }));
  $("dropZone").addEventListener("drop", (e) => addImageFiles(e.dataTransfer.files));

  function renderImages() {
    const imgs = state.project.images || [];
    if (selectedImg >= imgs.length) selectedImg = Math.max(0, imgs.length - 1);
    const box = $("imgList");
    box.innerHTML = "";
    imgs.forEach((im, i) => {
      const d = document.createElement("div");
      d.className = "thumb" + (i === selectedImg ? " sel" : "");
      const src = imgSrc(im);
      d.innerHTML = (src ? '<img alt="">' : '<div style="height:56px"></div>') + '<button class="rm" title="削除">✕</button><div class="cap"></div>';
      if (src) d.querySelector("img").src = src;
      d.querySelector(".cap").textContent = "画像" + (i + 1) + " " + (im.name || "");
      d.addEventListener("click", () => { selectedImg = i; render(); });
      d.querySelector(".rm").addEventListener("click", (e) => { e.stopPropagation(); pushUndo(); imgs.splice(i, 1); render(); });
      box.appendChild(d);
    });
    const det = $("imgDetail");
    det.innerHTML = "";
    if (!imgs.length) det.innerHTML = '<p class="muted small">参照画像はまだありません。</p>';
    imgs.forEach((im, i) => {
      const d = document.createElement("div");
      d.className = "imgdetail";
      const src = imgSrc(im);
      d.innerHTML = (src ? '<img alt="">' : '<div class="muted small">プレビューなし<br>（再読込後はファイル名のみ）</div>') +
        '<div><div class="muted small"></div><label class="field">用途<input type="text" data-k="role" placeholder="例：人物設定"></label><label class="field">メモ<input type="text" data-k="note" placeholder="例：衣装は左右の全身図を参照"></label></div>';
      if (src) d.querySelector("img").src = src;
      d.querySelector(".muted").textContent = "画像" + (i + 1) + "：" + (im.name || "");
      d.querySelectorAll("[data-k]").forEach((el) => {
        el.value = im[el.dataset.k] || "";
        el.addEventListener("input", () => { im[el.dataset.k] = el.value; renderDraftOnly(); autosave(); });
      });
      det.appendChild(d);
    });
  }

  document.querySelectorAll("#leftTabs button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#leftTabs button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".left .tabpane").forEach((p) => p.classList.toggle("hidden", p.dataset.pane !== b.dataset.tab));
  }));
  document.querySelectorAll("#cutTabs button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#cutTabs button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll("[data-cutpane]").forEach((p) => p.classList.toggle("hidden", p.dataset.cutpane !== b.dataset.tab));
  }));

  // ---------- 中央：カット ----------
  const CFIELDS = { c_name: "name", c_expression: "expression", c_motion: "motion", c_camera: "camera", c_shot: "shot", c_direction: "direction", c_sound: "sound", c_duration: "duration", c_marker: "marker" };
  Object.keys(CFIELDS).forEach((id) => {
    $(id).addEventListener("input", () => {
      const c = state.project.cuts[selected];
      if (!c) return;
      const k = CFIELDS[id];
      c[k] = k === "duration" ? Math.max(0, Number($(id).value) || 0) : $(id).value;
      render({ keepFocus: id, keepCutFields: true });
    });
  });

  function newCut() {
    return { id: C.uid(), name: "新しいカット", duration: 3, expression: "", motion: "", camera: "", shot: "", direction: "", sound: "", marker: "" };
  }
  $("btnAddCut").addEventListener("click", () => {
    pushUndo();
    state.project.cuts.splice(selected + 1, 0, newCut());
    selected = Math.min(selected + 1, state.project.cuts.length - 1);
    render();
  });
  $("btnDup").addEventListener("click", () => {
    const c = state.project.cuts[selected]; if (!c) return;
    pushUndo();
    const d = clone(c); d.id = C.uid(); d.name = (d.name || "") + "（複製）";
    state.project.cuts.splice(selected + 1, 0, d); selected++;
    render();
  });
  $("btnDel").addEventListener("click", () => {
    if (!state.project.cuts.length) return;
    pushUndo();
    state.project.cuts.splice(selected, 1);
    selected = Math.max(0, Math.min(selected, state.project.cuts.length - 1));
    render();
  });
  function move(dir) {
    const cuts = state.project.cuts; const j = selected + dir;
    if (j < 0 || j >= cuts.length) return;
    pushUndo();
    [cuts[selected], cuts[j]] = [cuts[j], cuts[selected]];
    selected = j; render();
  }
  $("btnLeft").addEventListener("click", () => move(-1));
  $("btnRight").addEventListener("click", () => move(1));
  $("btnUndo").addEventListener("click", () => {
    const prev = undoStack.pop();
    if (!prev) { toast("戻せる操作はありません"); return; }
    state = prev; selected = Math.min(selected, Math.max(0, state.project.cuts.length - 1));
    render();
  });
  $("btnFit").addEventListener("click", () => { pushUndo(); C.fitDuration(state.project); render(); toast("カット合計を全体尺に合わせました"); });
  $("btnSnap").addEventListener("click", () => {
    if (!(Number(state.project.bpm) > 0)) { toast("先にBPMを入れてください"); return; }
    pushUndo(); C.snapBeats(state.project, false); render(); toast("カット境界を拍に合わせました");
  });

  // ---------- 右：補助・原稿 ----------
  const assist = {
    calmExpr(c) { if (!c) return "カットがありません"; c.expression = (c.expression ? c.expression + "。" : "") + "大げさにせず、控えめに感情を出す"; return "選択カットの表情に「控えめに」を加えました"; },
    closeCam(c) { if (!c) return "カットがありません"; c.camera = "ゆっくり寄る"; return "カメラを「ゆっくり寄る」にしました"; },
    pullCam(c) { if (!c) return "カットがありません"; c.camera = "ゆっくり引く"; return "カメラを「ゆっくり引く」にしました"; },
    stillCam(c) { if (!c) return "カットがありません"; c.camera = "固定"; return "カメラを「固定」にしました"; },
    smallMotion(c) { if (!c) return "カットがありません"; c.motion = (c.motion ? c.motion + "。" : "") + "動きは小さく、ゆっくり"; return "選択カットの動きに「小さく、ゆっくり」を加えました"; },
    marker(c) {
      if (!c) return "カットがありません";
      const ch = state.project.characters[0];
      if (!ch || !ch.appearance) return "主役の外見・衣装の固定が空欄です";
      c.marker = ch.appearance; return "選択カットに外見の目印を入れました";
    },
    allMarker() {
      const ch = state.project.characters[0];
      if (!ch || !ch.appearance) return "主役の外見・衣装の固定が空欄です";
      state.project.cuts.forEach((c) => { c.marker = ch.appearance; });
      return "全カットに外見の目印を入れました";
    },
    fit() { C.fitDuration(state.project); return "カット合計を全体尺に合わせました"; },
    snap() { if (!(Number(state.project.bpm) > 0)) return "先にBPMを入れてください"; C.snapBeats(state.project, false); return "カット境界を拍に合わせました"; },
  };
  $("assist").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]"); if (!b) return;
    pushUndo();
    const msg = assist[b.dataset.act](state.project.cuts[selected]);
    $("assistMsg").textContent = msg;
    render();
  });

  function currentOutput() {
    if (state.mode === "manual" && typeof state.manualText === "string") return state.manualText;
    return C.buildPrompt(state.project);
  }

  $("btnReq").addEventListener("click", () => {
    $("reqText").value = C.revisionRequest(state.project, $("instruction").value, currentOutput());
  });
  $("instruction").addEventListener("input", () => {
    if ($("reqText").value) $("reqText").value = C.revisionRequest(state.project, $("instruction").value, currentOutput());
  });
  $("btnCopyReq").addEventListener("click", () => {
    if (!$("reqText").value) $("reqText").value = C.revisionRequest(state.project, $("instruction").value, currentOutput());
    copyText($("reqText").value, "修正依頼文をコピーしました");
  });

  function setMode(mode) {
    if (mode === "manual" && typeof state.manualText !== "string") state.manualText = C.buildPrompt(state.project);
    state.mode = mode;
    render();
  }
  document.querySelectorAll("#draftTabs button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  $("btnEdit").addEventListener("click", () => { if (state.mode !== "manual") setMode("manual"); $("draft").focus(); });
  $("draft").addEventListener("input", () => {
    if (state.mode !== "manual") return;
    state.manualText = $("draft").value;
    updateCount();
    autosave();
  });
  $("btnCopy").addEventListener("click", () => copyText(currentOutput(), "原稿をコピーしました"));
  $("btnTxt").addEventListener("click", () => { download(safeName(state.project.title) + "_muse.txt", currentOutput()); toast("TXTを保存しました"); });
  $("btnSaveJson").addEventListener("click", () => { download(safeName(state.project.title) + ".json", C.exportJSON(state), "application/json"); toast("JSONを保存しました"); });
  $("fileJson").addEventListener("change", (e) => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const st = C.importJSON(r.result);
        pushUndo();
        state = st; selected = 0; selectedImg = 0;
        render(); toast("JSONを読み込みました");
      } catch (err) { toast("読み込めませんでした：" + err.message); }
    };
    r.readAsText(f);
    e.target.value = "";
  });

  // ---------- サンプル ----------
  function renderSampleBar() {
    const bar = $("sampleBar");
    bar.querySelectorAll("button").forEach((b) => b.remove());
    SAMPLES.forEach((s) => {
      const b = document.createElement("button");
      b.textContent = s.label; b.dataset.sample = s.id;
      b.classList.toggle("active", state.sampleId === s.id);
      b.addEventListener("click", () => {
        pushUndo();
        state = loadSample(s.id); selected = 0; selectedImg = 0;
        render(); toast(s.label + " のサンプルを読み込みました（「戻す」で元に戻せます）");
      });
      bar.appendChild(b);
    });
  }

  // ---------- 描画 ----------
  function setVal(id, v, keepFocus) {
    if (keepFocus === id) return;
    const el = $(id);
    const s = v == null ? "" : String(v);
    if (el.value !== s) el.value = s;
  }

  function updateCount() {
    const t = $("draft").value;
    $("charCount").textContent = t.length.toLocaleString("ja-JP") + " 文字";
  }

  function renderDraftOnly() {
    if (state.mode === "auto") $("draft").value = C.buildPrompt(state.project);
    updateCount();
  }

  function render(opts) {
    opts = opts || {};
    const p = state.project;
    Object.keys(PFIELDS).forEach((id) => {
      let v = p[PFIELDS[id]];
      if (PFIELDS[id] === "bpm" && !(Number(v) > 0)) v = "";
      setVal(id, v, opts.keepFocus);
    });
    document.querySelectorAll("#presets button[data-sec]").forEach((b) => b.classList.toggle("active", Number(b.dataset.sec) === Number(p.duration)));
    renderChars();
    renderImages();
    renderSampleBar();

    const cuts = p.cuts;
    if (selected >= cuts.length) selected = Math.max(0, cuts.length - 1);
    const t = C.timing(p);
    const tot = C.totals(p);
    const fps = Number(p.fps) || 24;

    // タイムライン
    const tl = $("timeline");
    tl.innerHTML = "";
    const thumb = imgSrc(p.images[selectedImg] || p.images[0]);
    cuts.forEach((c, i) => {
      const b = document.createElement("button");
      b.className = "tl-item" + (i === selected ? " sel" : "");
      b.innerHTML = '<div class="thumbimg"><span class="no"></span><span class="dur"></span></div><div class="nm"></div>';
      if (thumb) b.querySelector(".thumbimg").style.backgroundImage = 'url("' + thumb.replace(/"/g, "%22") + '")';
      b.querySelector(".no").textContent = String(i + 1).padStart(2, "0");
      b.querySelector(".dur").textContent = C.sec(Number(c.duration) || 0) + "s";
      b.querySelector(".nm").textContent = c.name || "（無題）";
      b.title = c.name || "";
      b.addEventListener("click", () => { selected = i; render(); });
      tl.appendChild(b);
    });
    $("tlSummary").textContent = C.sec(tot.seconds) + "秒 / " + cuts.length + " cuts";
    $("stTotal").innerHTML = "合計尺 <b>" + C.sec(tot.seconds) + "</b> 秒（全体尺 " + C.sec(tot.target) + "秒）";
    $("stFrames").innerHTML = "<b>" + tot.frames + "</b> F";
    $("stBpm").innerHTML = "<b>" + (Number(p.bpm) > 0 ? p.bpm : "—") + "</b> BPM";

    const ul = $("checks");
    ul.innerHTML = "";
    C.checks(p).forEach((c) => { const li = document.createElement("li"); li.className = c.level; li.textContent = (c.level === "ok" ? "✓ " : c.level === "warn" ? "⚠ " : "・ ") + c.text; ul.appendChild(li); });

    // プレビュー
    const c = cuts[selected];
    const tt = t[selected];
    $("pvTitle").textContent = c ? "CUT " + String(selected + 1).padStart(2, "0") + "　" + (c.name || "") : "CUT —";
    $("pvTime").textContent = tt ? C.sec(tt.startSec) + " – " + C.sec(tt.endSec) + " 秒" : "";
    const im = p.images[selectedImg] || p.images[0];
    const src = imgSrc(im);
    $("pvImg").hidden = !src; $("pvEmpty").hidden = !!src;
    if (src) $("pvImg").src = src;
    $("pvTag").textContent = im ? "REF " + String((p.images.indexOf(im)) + 1).padStart(2, "0") + " / " + p.aspect : p.aspect;
    $("pvImgCount").textContent = "参照画像 " + p.images.length + "枚";
    const pv = $("preview");
    const ar = String(p.aspect || "16:9").split(":").map(Number);
    pv.style.aspectRatio = ar[0] && ar[1] ? ar[0] + " / " + ar[1] : "16 / 9";
    if (ar[1] > ar[0]) { pv.style.maxWidth = "360px"; pv.style.margin = "0 auto"; } else { pv.style.maxWidth = ""; }

    // カット編集欄
    Object.keys(CFIELDS).forEach((id) => {
      if (opts.keepCutFields && opts.keepFocus === id) return;
      setVal(id, c ? c[CFIELDS[id]] : "", null);
      $(id).disabled = !c;
    });
    $("c_range").value = tt ? C.sec(tt.startSec) + " – " + C.sec(tt.endSec) + " 秒／" + tt.startFrame + "–" + tt.endFrame + " フレーム" + (tt.beats != null ? "／" + C.beatsText(tt.beats) : "") : "";

    // 音楽タブ
    const bpm = Number(p.bpm) || 0;
    $("beatInfo").textContent = bpm > 0 ? "1拍 = " + (60 / bpm).toFixed(3) + " 秒、1小節（4拍）= " + (240 / bpm).toFixed(3) + " 秒。全体 " + ((tot.seconds * bpm) / 60).toFixed(1) + " 拍。" : "BPMは未設定です。";

    // 原稿
    document.querySelectorAll("#draftTabs button").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
    const draft = $("draft");
    if (state.mode === "manual") {
      draft.readOnly = false;
      if (document.activeElement !== draft) draft.value = state.manualText || "";
      $("draftNote").textContent = "手で編集した原稿です。設定を変えても上書きしません。自動下書きに戻すと、設定から作り直します。";
    } else {
      draft.readOnly = true;
      draft.value = C.buildPrompt(p);
      $("draftNote").textContent = "設定に連動した下書きです。AI実行はしません。";
    }
    updateCount();
    if ($("reqText").value) $("reqText").value = C.revisionRequest(p, $("instruction").value, currentOutput());
    autosave();
  }

  // 起動
  state = restore() || loadSample("charles");
  render();

  // 自動チェック用
  window.PBApp = {
    getState: () => clone(state),
    output: currentOutput,
    loadSample: (id) => { state = loadSample(id); selected = 0; render(); },
  };
})();
