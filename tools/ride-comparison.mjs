// Reproduce the browser's Speed test for the centre line at station 15 m.
import { speeds, comparison, sweepCSV } from "../src/drive/trial.mjs";
import { names } from "../src/drive/terrain.mjs";

const course = process.argv[2] ?? "washboard";
if (!names.includes(course)) throw new RangeError("Choose ridge, ruts or washboard");
const station = 15,
  line = 0;
const rows = speeds.map((v) => comparison(course, v, station, line));
process.stdout.write(sweepCSV(rows, course, station, line));
