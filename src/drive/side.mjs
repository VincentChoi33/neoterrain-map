// A CPU-only cutaway keeps the numerical experiment and both dampers usable
// if a driver cannot create a 3D context. Wheel heights are not cosmetic.
import { centre } from "./terrain.mjs";
import { corners, SPEC } from "./dynamics.mjs";
export function sidePlot(host) {
  const canvas = document.createElement("canvas"),
    c = canvas.getContext("2d");
  host.appendChild(canvas);
  function render(run, key) {
    const width = host.clientWidth,
      height = host.clientHeight,
      scale = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = width * scale;
      canvas.height = height * scale;
    }
    c.setTransform(scale, 0, 0, scale, 0, 0);
    const bg = c.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, "#172b31");
    bg.addColorStop(0.56, "#345250");
    bg.addColorStop(1, "#17231e");
    c.fillStyle = bg;
    c.fillRect(0, 0, width, height);
    const ch = run[key],
      px = Math.min(width / 10, height / 6.5);
    const cx = width * 0.46,
      cy = height * 0.48;
    const X = (d) => cx + px * d,
      Y = (y) => cy - (y - ch.y) * px;
    c.lineWidth = 1;
    c.strokeStyle = "rgba(216,234,227,.12)";
    for (let y = Math.floor(ch.y - 5); y < ch.y + 5; y++) {
      c.beginPath();
      c.moveTo(0, Y(y));
      c.lineTo(width, Y(y));
      c.stroke();
    }
    for (let j = 0; j < 2; j++) {
      const u = (j ? -0.86 : 0.86) + run.offset;
      c.beginPath();
      c.moveTo(0, height);
      for (let k = 0; k <= width + 4; k += 2) {
        const s = run.s + (k - cx) / px;
        c.lineTo(k, Y(run.height(centre(s) + u, s)));
      }
      c.lineTo(width, height);
      c.closePath();
      c.fillStyle = j ? "#273930" : "#3b5344";
      c.fill();
      c.strokeStyle = j ? "#a6be99" : "#6e9b83";
      c.lineWidth = 2;
      c.stroke();
    }
    c.save();
    c.translate(cx, cy);
    c.scale(px, px);
    c.rotate(-ch.pitch);
    c.fillStyle = "#172324";
    c.fillRect(-2.15, 0.14, 4.35, 0.22);
    c.fillStyle = "#ff9339";
    c.beginPath();
    c.moveTo(-2.08, 0.23);
    c.lineTo(-2.08, -0.96);
    c.lineTo(0.83, -0.96);
    c.lineTo(1.18, -0.26);
    c.lineTo(2.08, -0.18);
    c.lineTo(2.08, 0.23);
    c.fill();
    c.fillStyle = "#152829";
    c.fillRect(-1.98, -0.85, 1.1, 0.53);
    c.fillRect(-0.76, -0.85, 0.75, 0.53);
    c.fillRect(0.09, -0.85, 0.73, 0.53);
    c.fillRect(-1.92, -1.13, 2.58, 0.082);
    c.fillRect(-2.43, -0.46, 0.35, 0.81);
    c.fillStyle = "#ecdec1";
    c.fillRect(0.21, -1.36, 0.28, 0.23);
    c.restore();
    for (const j of [1, 3, 0, 2]) {
      const w = ch.wheels[j],
        x = X(corners[j][1]),
        y = Y(w.y);
      const ax = X(corners[j][1]),
        ay = Y(ch.y + corners[j][1] * ch.pitch + corners[j][0] * ch.roll);
      c.strokeStyle = w.load === 0 ? "#ff734c" : "#ffd77a";
      c.lineWidth = 3;
      c.beginPath();
      for (let k = 0; k <= 10; k++) c.lineTo(ax + ((k % 2) - 0.5) * px * 0.12, ay + ((y - ay) * k) / 10);
      c.stroke();
      for (const [r, col] of [
        [1, "#111a1d"],
        [0.61, "#697473"],
        [0.47, "#243a3c"],
        [0.16, "#aab6ad"],
      ]) {
        c.fillStyle = col;
        c.beginPath();
        c.arc(x, y, SPEC.tireRadius * px * r, 0, Math.PI * 2);
        c.fill();
      }
      c.strokeStyle = "#abb6ac";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(
        x + px * 0.2 * Math.sin(run.distance / SPEC.tireRadius),
        y - px * 0.2 * Math.cos(run.distance / SPEC.tireRadius),
      );
      c.stroke();
    }
  }
  return {
    render,
    setCamera() {},
    destroy() {
      canvas.remove();
    },
  };
}
