import { comparison, speeds, trial, sweepCSV } from "./trial.mjs";
import { Run, DT, tunes } from "./dynamics.mjs";
import { sidePlot } from "./side.mjs";
import { names, clamp, END } from "./terrain.mjs";

const source = new URL(location.href);
if (source.searchParams.has("view") || source.searchParams.has("scene"))
  location.replace("atlas.html" + location.search);
else boot();

function boot() {
  const $ = (id) => document.getElementById(id);
  const set = (id, v) => {
    if ($(id).textContent !== v) $(id).textContent = v;
  };
  const on = (id, fn) => $(id).addEventListener("click", fn);
  const all = (q) => [...document.querySelectorAll(q)];
  const param = source.searchParams,
    languageKey = "neoterrain_language";
  let saved;
  try {
    saved = localStorage.getItem(languageKey);
  } catch {}
  let lang =
    [param.get("lang"), saved].find((q) => ["ko", "en"].includes(q)) ||
    (navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en");
  const t = (en, ko) => (lang === "ko" ? ko : en);
  const name = (e, v) => {
    e.title = v;
    e.setAttribute("aria-label", v);
  };
  const icon = (node, key) => {
    node.style.setProperty("--icon", `url("../../assets/drive/${key}.svg")`);
    node.setAttribute("aria-hidden", "true");
  };
  function courseLabel(k) {
    return {
      ridge: t("Rocky ridge", "암석 능선"),
      ruts: t("Deep ruts", "바퀴 자국"),
      washboard: t("Washboard", "빨래판 요철"),
    }[k];
  }
  const ui = $("sheet"),
    host = $("world"),
    slider = $("target");
  let course = names.includes(param.get("course")) ? param.get("course") : "ridge";
  let mode = ["chase", "side", "rig", "scan"].includes(param.get("camera")) ? param.get("camera") : "chase";
  let fallback = false,
    active = Object.hasOwn(tunes, param.get("damper")) ? param.get("damper") : "trail";
  const requested = Number(param.get("speed"));
  let speed = Number.isInteger(requested) && requested >= 5 && requested <= 48 ? requested : 24;
  let line = 0,
    playing = param.get("paused") !== "1" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let run = new Run(course, speed),
    world = sidePlot(host),
    lastScan = null;
  let results = null,
    testing = false;
  const station = Number(param.get("trial"));
  if (Number.isFinite(station) && station >= 8 && station <= END - 8) {
    line = [-1, 0, 1].includes(Number(param.get("line"))) ? Number(param.get("line")) : 0;
    run = trial(course, speed, station, line);
    if (!param.has("camera")) mode = "rig";
    testing = true;
  } else if (param.get("bump") === "1") run.placeBump(15);
  // This slows the viewer's clock only. The integrator and prescribed
  // vehicle speed continue in physical seconds.
  function playback() {
    if (!run.bump) return 1;
    const d = run.bump.station - run.s;
    return d < 3.5 && d > -4.2 ? (run.speed >= 4 ? 0.25 : 0.5) : 1;
  }
  let accumulated = 0,
    lastFrame = 0,
    drawTime = 0,
    lastUI = 0,
    clearMessageAt = 0;

  const buttons = all("[data-mode]");
  function status(value) {
    set("message", value);
    clearMessageAt = performance.now() + 3000;
  }
  function localize() {
    document.documentElement.lang = lang;
    document.title = t("Ridgeline · Vehicle dynamics", "Ridgeline · 차량 동역학");
    all("[data-ko]").forEach((n) => {
      n.dataset.en ??= n.textContent;
      n.textContent = t(n.dataset.en, n.dataset.ko);
    });
    all("[data-alt]").forEach((n) => name(n, t(n.dataset.alt, n.dataset.kalt)));
    all("i[data-icon]").forEach((n) => icon(n, n.dataset.icon));
    set("lang", t("한국어", "English"));
    $("atlas").href = "atlas.html?lang=" + lang;
    set("sampleWindow", t("3 s RMS", "3초 RMS"));
    set(
      "scope",
      fallback
        ? t("2D cutaway · Synthetic track", "평면 모형 · 합성 노면")
        : t("Synthetic track · Guided drive", "합성 시험로 · 자동 주행"),
    );
    const corner = ["FL", "FR", "RL", "RR"];
    $("suspension").innerHTML = corner
      .map(
        (s, i) =>
          `<div class="wheel" id="corner${i}"><span>${s}</span><b><i></i></b><output>0</output></div>`,
      )
      .join("");
    controls();
    update();
  }
  function controls() {
    const reset = run.over;
    icon($("play").querySelector("i"), reset ? "refresh-cw" : playing ? "pause" : "play");
    name(
      $("play"),
      reset ? t("Replay", "다시 재생") : playing ? t("Pause", "일시 정지") : t("Resume", "재생"),
    );
    set("road", courseLabel(course));
    set("courseLabel", courseLabel(course));
    buttons.forEach((b) => {
      b.setAttribute("aria-pressed", String(mode === b.dataset.mode));
      b.disabled = fallback && b.dataset.mode !== "side";
    });
    all("[data-damper]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.damper === active)));
    all("[data-line]").forEach((b) =>
      b.setAttribute("aria-pressed", String(Number(b.dataset.line) === line)),
    );
    slider.value = speed;
    slider.style.setProperty("--value", ((speed - 5) / 43) * 100 + "%");
    slider.setAttribute("aria-valuetext", speed + " km/h");
    set("setting", speed + " km/h");
    $("scanStatus").hidden = mode !== "scan" || !lastScan;
  }
  function chart() {
    const canvas = $("chart"),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== w * 2 || canvas.height !== h * 2) {
      canvas.width = 2 * w;
      canvas.height = 2 * h;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const data = run.rows.slice(-80),
      limit = Math.max(6, ...data.flatMap((r) => [Math.abs(r[5]), Math.abs(r[17])]));
    ctx.fillStyle = "#ffffff40";
    ctx.fillRect(0, h / 2, w, 0.7);
    const traces = active === "trail" ? [17, 5] : [5, 17];
    for (const [j, q] of traces.entries()) {
      ctx.strokeStyle = q === 5 ? "#ffb052" : "#a1e4d4";
      ctx.lineWidth = j ? 1.8 : 1.15;
      ctx.globalAlpha = j ? 1 : 0.82;
      ctx.setLineDash(j ? [] : [4, 2]);
      ctx.beginPath();
      data.forEach((r, i) =>
        ctx.lineTo((w * (i + 80 - data.length)) / 79, h * (0.5 - (0.46 * r[q]) / limit)),
      );
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function update() {
    const body = run[active],
      degrees = 180 / Math.PI;
    const bump = run.bump,
      dist = bump ? bump.station - run.s : Infinity;
    $("bump").disabled =
      run.over || (dist > -10 && !!bump) || run.s + Math.max(9, run.speed * 2.25) > END - 8;
    $("bump").querySelector("span").textContent = run.over
      ? t("Run complete", "주행 완료")
      : !bump || dist <= -10
        ? t("Add 14 cm bump", "14 cm 요철 추가")
        : dist > 1
          ? t(`Bump in ${Math.round(dist)} m`, `${Math.round(dist)} m 앞 요철`)
          : t(`Peak ${bump[active].toFixed(1)} m/s²`, `최대 ${bump[active].toFixed(1)} m/s²`);
    const rate = playback();
    $("rate").hidden = rate === 1;
    if (rate !== 1) set("rate", t("Slow motion", "느린 재생") + " · " + rate + "×");
    set("speed", Math.round(run.speed * 3.6));
    set(
      "slope",
      t("Pitch ", "피치 ") +
        (body.pitch * degrees).toFixed(1) +
        "° · " +
        t("Roll ", "롤 ") +
        (body.roll * degrees).toFixed(1) +
        "°",
    );
    set("metres", Math.min(END, Math.floor(run.s)) + " m");
    $("bar").firstElementChild.style.width = clamp((run.s / END) * 100, 0, 100) + "%";
    set("rms", run.rms(active).toFixed(2));
    set("compareTrail", t("Trail ", "트레일 ") + run.rms("trail").toFixed(1));
    set("compareFirm", t("Firm ", "단단 ") + run.rms("firm").toFixed(1));
    for (const [i, wh] of body.wheels.entries()) {
      const c = $("corner" + i),
        n = Math.round(1000 * wh.compression),
        p = clamp(n / 180, -1, 1) * 50;
      c.dataset.contact = String(wh.load > 0);
      c.querySelector("output").textContent = wh.load > 0 ? n : t("Air", "뜸");
      const bar = c.querySelector("i");
      bar.style.width = Math.abs(p) + "%";
      bar.style.left = 50 + Math.min(0, p) + "%";
      bar.style.background = p > 0 ? "#ffb052" : "#9be5d2";
    }
    if (mode === "scan" && lastScan) {
      $("scanStatus").hidden = false;
      set(
        "scanStatus",
        t("Ground returns", "지면 반사점") +
          " · " +
          lastScan.hits.length / 4 +
          " / " +
          lastScan.rays +
          " · 38 m",
      );
    }
    chart();
  }
  function changeCamera(kind) {
    mode = kind;
    lastScan = null;
    set("message", "");
    world.setCamera(kind);
    if (kind === "rig")
      status(
        t(
          "Orange · compressed   Mint · extended   Red · unloaded",
          "주황 · 압축   민트 · 신장   빨강 · 하중 없음",
        ),
      );
    controls();
    drawTime = 0;
  }
  function adjust(value) {
    testing = false;
    speed = clamp(Math.round(value), 5, 48);
    controls();
    if (run.over) restart();
  }
  function chooseLine(n) {
    testing = false;
    line = clamp(n, -1, 1);
    controls();
    if (!playing) status(t("Resume to shift the test line.", "재생하면 주행선이 바뀝니다."));
  }
  function restart() {
    testing = false;
    run = new Run(course, speed, 0, line);
    lastScan = null;
    set("message", "");
    accumulated = 0;
    drawTime = 0;
    playing = true;
    controls();
    update();
    world.setCamera(mode);
  }
  function play() {
    if (run.over) {
      restart();
      return;
    }
    playing = !playing;
    lastFrame = 0;
    controls();
  }
  function dialog(title, body) {
    set("heading", title);
    $("content").innerHTML = body;
    ui.showModal();
    ui.scrollTop = 0;
  }
  function speedTest() {
    const station = run.bump?.station ?? 15;
    // A fresh sweep fixes the selected line. The live driver's last lateral
    // manoeuvre and changing target speed are deliberately excluded.
    const values = speeds.map((v) => comparison(course, v, station, line));
    results = { station, values };
    const max = Math.ceil(
      Math.max(...values.flatMap((r) => [r.trail, r.firm, r.noStripTrail, r.noStripFirm])),
    );
    const bar = (v, base, kind) =>
      `<span class="stripLine ${kind}"><i style="width:${(100 * v) / max}%"></i><b style="left:${(100 * base) / max}%"></b><output>${v.toFixed(2)}</output></span>`;
    const rows = values
      .map(
        (
          r,
        ) => `<button data-retest="${r.speed}" aria-description="${t("Replay at", "다시 주행")} ${r.speed} km/h · ${t("Trail", "트레일")} ${r.trail.toFixed(2)}, ${t("Firm", "단단하게")} ${r.firm.toFixed(2)} m/s². ${t("Without bump", "요철 없음")} ${r.noStripTrail.toFixed(2)}, ${r.noStripFirm.toFixed(2)} m/s²">
    <strong>${r.speed}</strong>${bar(r.trail, r.noStripTrail, "trail")}${bar(r.firm, r.noStripFirm, "firm")}<span aria-hidden="true">↗</span></button>`,
      )
      .join("");
    const lane = line === 0 ? t("Centre", "중앙") : line < 0 ? t("Left", "왼쪽") : t("Right", "오른쪽");
    const same = courseLabel(course) + " · " + lane + " · " + station.toFixed(1) + " m";
    dialog(
      t("One bump, six speeds", "한 요철, 여섯 가지 속도"),
      `<p class="trial-caption">${same}</p>
    <p>${t("Each bar shows peak vertical acceleration with the 14 cm bump. A white mark shows the same stretch without it. Select a speed to replay that run in slow motion.", "14 cm 요철이 있을 때의 최대 수직 가속도입니다. 흰 선은 요철이 없을 때의 값입니다. 속도를 누르면 해당 구간을 느린 화면으로 다시 볼 수 있습니다.")}</p>
    <div class="sweepHead"><span>km/h</span><span>${t("Trail", "트레일")}</span><span>${t("Firm", "단단하게")}</span><span></span></div>
    <div id="sweepRows">${rows}</div>
    <div class="sweepKey">0 – ${max} m/s² · ${t("Same scale on both sides", "양쪽 눈금 동일")}</div>
    <p>${t("Each run holds the selected line and speed from the approach. The 8 m window starts 3 m before the crest. These are synthetic responses, not speed recommendations.", "각 실험은 진입 전부터 같은 주행선과 속도를 유지합니다. 요철 정상 3 m 전부터 8 m를 측정합니다. 합성 실험으로 실제 주행 속도를 권장하지 않습니다.")}</p>
    <button id="saveSweep">${t("Download all comparisons", "비교 기록 저장")} · CSV</button>
    <a id="trialLink">${t("Replay this strip", "같은 요철 다시 보기")} · ${speed} km/h ↗</a>`,
    );
    const query = new URLSearchParams({
      lang,
      course,
      line: String(line),
      speed: String(speed),
      trial: String(station),
      damper: active,
    });
    $("trialLink").href = "?" + query;
  }
  function retest(v) {
    run = trial(course, v, results.station, line);
    speed = v;
    lastScan = null;
    accumulated = 0;
    lastFrame = 0;
    drawTime = 0;
    playing = true;
    testing = true;
    ui.close();
    changeCamera(fallback ? "side" : "rig");
    update();
  }
  function metrics() {
    const unit = t("wheel·s", "바퀴·초");
    const r = (en, ko, v) => `<div><dt>${t(en, ko)}</dt><dd>${v}</dd></div>`;
    const html = ["trail", "firm"]
      .map(
        (
          k,
        ) => `<h3>${k === "trail" ? t("Trail", "트레일") : t("Firm", "단단하게")} · ${tunes[k]} N·s/m</h3><dl>
     ${r("Body RMS (last 3 s)", "최근 3초 진동", run.rms(k).toFixed(2) + " m/s²")}
     ${r("Peak since start", "누적 최고 가속도", run[k].peak.toFixed(2) + " m/s²")}
     ${run.bump ? r("Peak near test strip", "요철 구간 최대 가속도", run.s < run.bump.station - 3 ? "—" : run.bump[k].toFixed(2) + " m/s²") : ""}
     ${r("Unloaded wheel time", "하중이 없는 시간", run[k].air.toFixed(2) + " " + unit)}
    </dl>`,
      )
      .join("");
    dialog(
      t("Ride comparison", "주행 비교"),
      `<p>${t("Both suspensions follow the same line at the same speed. Unloaded time sums the time at zero tyre force across all four wheels.", "같은 속도와 같은 주행선으로 두 설정을 비교합니다. 하중이 없는 시간은 네 바퀴의 접지력이 0인 시간을 모두 더한 값입니다.")}</p>${html}
     <button id="saveCsv">${t("Download 20 Hz telemetry", "20 Hz 측정 기록")} · CSV</button>
     ${lastScan && mode === "scan" ? `<button id="saveCloud">${t("Save current ground scan", "현재 지면 스캔 저장")} · PLY</button>` : ""}`,
    );
  }
  function save(data, filename) {
    const a = document.createElement("a");
    a.download = filename;
    a.href = URL.createObjectURL(
      new Blob([data], { type: filename.endsWith("csv") ? "text/csv" : "application/octet-stream" }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  on("bump", () => {
    if (run.insertBump()) {
      testing = false;
      playing = true;
      lastFrame = 0;
      controls();
      update();
    }
  });
  on("sweep", speedTest);
  on("play", play);
  on("reset", restart);
  on("metrics", metrics);
  buttons.forEach((b) => (b.onclick = () => changeCamera(b.dataset.mode)));
  slider.oninput = () => adjust(+slider.value);
  all("[data-line]").forEach((b) => (b.onclick = () => chooseLine(+b.dataset.line)));
  all("[data-damper]").forEach(
    (b) =>
      (b.onclick = () => {
        active = b.dataset.damper;
        controls();
        update();
        lastScan = null;
        status(t("Same track · ", "같은 노면 · ") + tunes[active] + " N·s/m");
      }),
  );
  on("course", () =>
    dialog(
      t("Choose a track", "노면 선택"),
      names
        .map(
          (k, i) =>
            `<button data-track="${k}" aria-pressed="${k === course}"><span>${courseLabel(k)}<small>${[t("Staggered rock steps and changing camber", "엇갈린 돌출부와 변하는 횡경사"), t("Uneven parallel grooves", "서로 높이가 다른 홈"), t("Repeating 1.55 m corrugations", "1.55 m 간격의 반복 요철")][i]}</small></span>${i + 1}/3</button>`,
        )
        .join("") +
        `<p>${t("A change of course restarts both vehicles.", "노면을 바꾸면 두 차량 모두 출발점부터 다시 시작합니다.")}</p>`,
    ),
  );
  on("info", () =>
    dialog(
      t("Vehicle experiment", "차량 실험"),
      t(
        `<p>Add a 14 cm bump and watch the four wheels absorb it. Try 12 and 36 km/h on the same road. Speed test compares the same 8 m section at six speeds, with and without a bump. Choose a row to replay. The camera slows at the strip while the vehicle keeps its specified speed. Compare the two traces. The solid line follows the damper you selected. Rig shows the suspension with extended display rods. Gold means compression, mint means extension and red means no tyre load.</p>
 <h3>What moves?</h3><p>A seven-degree-of-freedom ride model integrates the body’s vertical motion, pitch, roll and four wheel heights at 240 Hz. The wheel tracks share a prescribed speed and guided line. The damper force depends on the relative speed of each wheel and its body mount.</p>
 <h3>What is synthetic?</h3><p>All three courses, the vehicle parameters and the 38 m ground scan are synthetic. The scan intersects terrain only. Trees and stones outside the road are scenery. No real vehicle or safe speed is being certified.</p>
 <p>Change speed with ↑ / ↓ and shift the line with ← / →. Press Space to pause. Drag the scene to orbit.</p>`,
        `<p>14 cm 요철을 추가하고 바퀴 네 개의 반응을 보세요. 같은 노면에서 12 km/h와 36 km/h를 비교하세요. 속도 실험에서 요철이 있을 때와 없을 때를 여섯 가지 속도로 비교하고 행을 눌러 다시 주행할 수 있습니다. 요철 앞에서는 재생만 느려집니다. 실선은 현재 선택한 댐퍼 설정의 수직 가속도입니다. 서스펜션 시점에서는 스프링을 보기 쉽게 연장했습니다. 주황은 압축, 민트는 신장, 빨강은 하중 없음입니다.</p><h3>무엇이 움직이나요?</h3><p>차체의 수직 운동, 피치, 롤과 네 바퀴의 높이를 7자유도 모델로 초당 240회 계산합니다. 두 차량은 같은 주행선과 속도를 따릅니다. 댐퍼 설정에 따라 실제 힘이 달라집니다.</p><h3>합성 범위</h3><p>세 노면, 차량 파라미터, 38 m 지면 스캔은 합성입니다. 도로 바깥 나무와 바위는 배경이며 라이다는 지면만 계산합니다. 실제 차량의 안전 속도나 통과 가능성을 검증하지 않습니다.</p><p>↑ / ↓는 속도, ← / →는 주행선, 스페이스는 일시 정지입니다. 화면을 드래그해 시점을 돌릴 수 있습니다.</p>`,
      ) +
        `<a href="atlas.html?lang=${lang}">${t("Satellite terrain atlas", "위성 지형 지도")} ↗</a><a href="workspace.html?lang=${lang}">${t("SAM workspace", "SAM 분석 도구")} ↗</a><a href="https://github.com/VincentChoi33/neoterrain-map">GitHub ↗</a>`,
    ),
  );
  on("lang", () => {
    lang = t("ko", "en");
    try {
      localStorage.setItem(languageKey, lang);
    } catch {}
    const u = new URL(location.href);
    u.searchParams.set("lang", lang);
    history.replaceState(null, "", u);
    localize();
  });
  on("close", () => ui.close());
  $("content").onclick = (e) => {
    const attempt = e.target.closest("[data-retest]");
    if (attempt && results) retest(Number(attempt.dataset.retest));
    if (e.target.closest("#saveSweep") && results)
      save(sweepCSV(results.values, course, results.station, line), `ridgeline-${course}-speeds.csv`);
    const option = e.target.closest("[data-track]");
    if (option) {
      course = option.dataset.track;
      ui.close();
      restart();
    }
    if (e.target.closest("#saveCsv")) save(run.csv(), `ridgeline-${course}.csv`);
    if (e.target.closest("#saveCloud") && lastScan) {
      const xyz = lastScan.hits;
      const lines = [
        "ply",
        "format ascii 1.0",
        "comment Synthetic surface returns only. Metres. X right, Y up, Z negative station.",
        "element vertex " + xyz.length / 4,
        "property float x",
        "property float y",
        "property float z",
        "end_header",
      ];
      for (let i = 0; i < xyz.length; i += 4)
        lines.push(`${xyz[i].toFixed(4)} ${xyz[i + 1].toFixed(4)} ${(-xyz[i + 2]).toFixed(4)}`);
      save(lines.join("\n") + "\n", `ridgeline-${course}.ply`);
    }
  };
  document.addEventListener("keydown", (e) => {
    if (ui.open || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target === slider && e.key.startsWith("Arrow")) return;
    if (e.key === " " && e.target.matches("button,a")) return;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(e.key)) e.preventDefault();
    if (e.key === "ArrowLeft") chooseLine(line - 1);
    if (e.key === "ArrowRight") chooseLine(line + 1);
    if (e.key === "ArrowUp") adjust(speed + 2);
    if (e.key === "ArrowDown") adjust(speed - 2);
    if (e.key === " ") play();
  });
  function render(ts) {
    requestAnimationFrame(render);
    if (document.hidden) {
      lastFrame = 0;
      return;
    }
    const dt = lastFrame ? Math.min(0.65, (ts - lastFrame) / 1000) : 0;
    lastFrame = ts;
    const moving = playing && !ui.open && !run.over;
    if (moving) {
      accumulated += dt * playback();
      while (accumulated >= DT && !run.over) {
        run.tick(speed, line);
        accumulated -= DT;
        if (testing && run.s >= run.bump.station + 5) {
          playing = false;
          testing = false;
          accumulated = 0;
          controls();
          status(
            t("Trail ", "트레일 ") +
              run.bump.trail.toFixed(2) +
              t(" · Firm ", " · 단단 ") +
              run.bump.firm.toFixed(2) +
              " m/s²",
          );
          break;
        }
      }
      if (run.over) {
        playing = false;
        controls();
        status(t("Finish · Replay or change the surface.", "완주 · 다시 달리거나 노면을 선택하세요."));
      }
    }
    if (ts > clearMessageAt && $("message").textContent) set("message", "");
    if (ts - lastUI > 80) {
      update();
      lastUI = ts;
    }
    if (ts - drawTime < (moving ? 1000 / 65 : 1000 / 19)) return;
    const span = drawTime ? Math.min(0.5, (ts - drawTime) / 1000) : DT;
    drawTime = ts;
    lastScan = world.render(run, active, span);
  }
  function flat() {
    world?.destroy();
    host.replaceChildren();
    fallback = true;
    mode = "side";
    lastScan = null;
    world = sidePlot(host);
    host.dataset.renderer = "plan";
    localize();
  }
  function lost(e) {
    e.preventDefault();
    flat();
  }
  async function upgrade() {
    try {
      const { viewer } = await import("./view.mjs");
      const next = viewer(host, run, lost);
      next.setCamera(mode);
      next.render(run, active, DT);
      world.destroy();
      world = next;
      host.dataset.renderer = "3d";
      controls();
    } catch (e) {
      console.warn("2D vehicle cutaway enabled", e.message);
      flat();
    }
  }
  localize();
  world.render(run, active, DT);
  host.dataset.renderer = "loading";
  requestAnimationFrame(render);
  requestAnimationFrame(() => requestAnimationFrame(upgrade));
  window.addEventListener("pagehide", (e) => {
    if (!e.persisted) world.destroy();
  });
}
