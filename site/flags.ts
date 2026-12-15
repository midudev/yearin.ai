// Flags as a few pixels, rows split by "/", to color the countries of the rankings page. Emblems are left out
// and the inks are shared and lifted, because navy and black would vanish on the page.
const INKS: Record<string, string> = {
  r: "#e5383b", m: "#a3264a", o: "#ff8a2b", y: "#ffd23f", g: "#1fa055", b: "#3a67d6", s: "#74c0f5", w: "#f4f4f5", k: "#5b5b63",
};
export const FLAGS: Record<string, string> = {
  // the Americas
  AR: "s/w/s", BO: "r/y/g", BR: "ggggg/ggygg/gybyg/ggygg/ggggg", CA: "rwwwr/rwrwr/rwwwr", CL: "bww/rrr", CO: "y/y/b/r", CR: "b/w/r/r/w/b",
  CU: "rbbbb/rrwww/rrbbb/rrwww/rbbbb", DO: "bwr/www/rwb", EC: "y/y/b/r", GT: "sws", GY: "rygg/rryg/rygg", HN: "b/w/b", HT: "b/r",
  JM: "yggy/kyyk/yggy", MX: "gwr", NI: "b/w/b", PA: "wr/bw", PE: "rwr", PR: "brrr/bbww/bbrr/bbww/brrr", PY: "r/w/b", SR: "g/w/r/r/w/g", SV: "b/w/b",
  TT: "rrk/rkr/krr", US: "bbrrrr/bbwwww/bbrrrr/wwwwww/rrrrrr", UY: "yywww/yysss/wwwww/sssss/wwwww", VE: "y/b/r",
  // Europe
  AD: "byr", AL: "rrr/rkr/rrr", AT: "r/w/r", BA: "byyb/bbyb/bbbb", BE: "kyr", BG: "w/g/r", BY: "r/r/g", CH: "rrrrr/rrwrr/rwwwr/rrwrr/rrrrr",
  CY: "www/wow/www", CZ: "bww/brr", DE: "k/r/y", DK: "rwrrr/wwwww/rwrrr", EE: "b/k/w", ES: "r/y/y/r", FI: "wbwww/bbbbb/wbwww", FR: "bwr",
  GB: "brwrb/wwrww/rrrrr/wwrww/brwrb", GR: "b/w/b/w/b", HR: "r/w/b", HU: "r/w/g", IE: "gwo", IS: "brbbb/rrrrr/brbbb", IT: "gwr", LT: "y/g/r",
  LU: "r/w/s", LV: "m/w/m", MC: "r/w", MD: "byr", ME: "rrr/ryr/rrr", MK: "ryr/yyy/ryr", MT: "wr", NL: "r/w/b", NO: "rbrrr/bbbbb/rbrrr", PL: "w/r",
  PT: "ggrrr", RO: "byr", RS: "r/b/w", RU: "w/b/r", SE: "bybbb/yyyyy/bybbb", SI: "w/b/r", SK: "w/b/r", UA: "b/y", XK: "bbb/byb/bbb",
  // Asia
  AE: "rgg/rww/rkk", AF: "krg", AM: "r/b/o", AZ: "s/r/g", BD: "ggg/grg/ggg", BH: "wr", CN: "yrrr/rrrr/rrrr", GE: "wrw/rrr/wrw", HK: "rrr/rwr/rrr",
  ID: "r/w", IL: "bbb/www/wbw/www/bbb", IN: "o/w/g", IQ: "r/w/k", IR: "g/w/r", JO: "rkk/rrw/rgg", JP: "www/wrw/www", KG: "rrr/ryr/rrr",
  KH: "bbb/rwr/bbb", KP: "b/r/r/b", KR: "wwwww/wwrww/wwbww/wwwww", KW: "kgg/kww/krr", KZ: "sss/sys/sss", LA: "rrr/bwb/rrr", LB: "rrr/wgw/rrr",
  LK: "gomm", MM: "y/g/r", MN: "rbr", MO: "ggg/gwg/ggg", MY: "bbrr/bbww/rrrr/wwww", OM: "rww/rrr/rgg", PH: "wbb/wrr", PK: "wggg/wgwg/wggg",
  PS: "rkk/rrw/rgg", QA: "wmm", SA: "ggg/gwg/ggg", SG: "r/w", SY: "g/w/k", TH: "r/w/b/b/w/r", TJ: "r/w/g", TM: "gmgg", TR: "rrrrr/rwrwr/rrrrr",
  TW: "brr/rrr", UZ: "s/w/g", VN: "rrr/ryr/rrr", YE: "r/w/k",
  // Africa
  AO: "r/k", BF: "r/g", BJ: "gyy/grr", BW: "s/k/s", CD: "ssyr/syrs/yrss", CG: "ggy/gyr/yrr", CI: "owg", CM: "gry", CV: "b/w/r/w/b", DZ: "ggww/grrw/ggww",
  EG: "r/w/k", ET: "g/y/r", GA: "g/y/b", GH: "r/y/g", GN: "ryg", KE: "k/w/r/w/g", LR: "brr/bww/rrr", LY: "r/k/k/g", MA: "rrr/rgr/rrr", MG: "wrr/wgg",
  ML: "gyr", MR: "r/g/r", MU: "r/b/y/g", MZ: "rgg/rkk/ryy", NA: "bbr/brg/rgg", NE: "o/w/g", NG: "gwg", RW: "s/s/y/g", SD: "grr/gww/gkk", SL: "g/w/b",
  SN: "gyr", SO: "sss/sws/sss", TD: "byr", TN: "rrr/rwr/rrr", TZ: "ggyk/gyky/ykyb/kybb", UG: "k/y/r", ZA: "krr/ggg/kbb", ZW: "wgg/wyy/wrr",
  // Oceania
  AU: "rwbb/bbbw/wbwb", NZ: "rwbb/bbbr/bbrb",
};
const rowsOf = (id: string) => (FLAGS[id] ?? "w").split("/");

/** The flag's color at a point from 0 to 1 of its width and height. */
export function flagAt(id: string, x: number, y: number) {
  const rows = rowsOf(id), row = rows[Math.min(rows.length - 1, Math.floor(y * rows.length))];
  return INKS[row[Math.min(row.length - 1, Math.floor(x * row.length))]];
}
/** The flag in one line: its stripes in order or, when it isn't striped, its colors from most to least. */
export function flagLine(id: string) {
  const rows = rowsOf(id);
  const line = rows.every((r) => new Set(r).size === 1) ? rows.map((r) => r[0]) : rows.length === 1 ? [...rows[0]] : [...rows.join("")];
  if (rows.length > 1 && line.length > rows.length) {
    const count = (ink: string) => line.filter((x) => x === ink).length;
    line.sort((a, b) => count(b) - count(a) || a.localeCompare(b));
  }
  return line.map((ink) => INKS[ink]);
}
