import { ease, glow, gradient, surface, type Brush } from "./drawing";
import type { BookArt } from "./book";

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

// The drawings share a 1586 by 992 artboard. Each pose describes the spine
// top, the projected width of a board and the vector down its spine.
function pose(x: number, y: number, u: number, v: number, a: number, b: number) {
  return new DOMMatrix([u, v, a, b, x, y]);
}

function place(c: Brush, matrix: DOMMatrix) {
  c.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
}

function piece(c: Brush, image: HTMLImageElement, path: Path2D, shade = 0) {
  c.save();
  c.clip(path);
  c.drawImage(image, 0, 0);
  if (shade) {
    c.fillStyle = `rgba(53,20,7,${shade})`;
    c.fillRect(0, 0, 1586, 992);
  }
  c.restore();
}

// Coordinates traced on the originals. The resting poses bypass the masks.
const front = `M258 190 Q256 136 312 137 L1219 79 Q1234 77 1236 96
  L1362 698 Q1366 716 1349 717 L361 786 Q311 776 307 819 Z`;
const right = `M788 121 Q814 103 866 104 L1436 106 Q1450 105 1450 125
  L1465 802 Q1466 818 1450 818 L830 815 Q810 828 788 823 Z`;
const left = `M791 122 Q754 102 712 104 L149 106 Q132 105 132 123
  L122 805 Q120 818 135 818 L747 815 Q768 827 791 824 Z`;
const bookmark = `M844 786 L881 784 C883 901 889 877 955 914 L989 949
  L959 937 L962 964 C919 905 840 948 844 786 Z`;

export function bindingMotion({ cover, atlas }: BookArt) {
  const face = new Path2D(front), verso = new Path2D(left), recto = new Path2D(right);
  const ribbon = new Path2D(bookmark);
  const coverUV = pose(259, 138, 975, -58, 49, 672).inverse();
  const pageUV = pose(790, 107, 670, 0, 0, 710).inverse();
  const leftUV = pose(790, 107, -670, 0, 0, 710).inverse();

  return (c: Brush, p: number) => {
    // The board pivots around its bound edge. Track that hinge as the
    // camera pulls back. The reverse of the board is the left-hand page.
    const turn = p * Math.PI;
    const lift = Math.sin(turn);
    const cos = Math.cos(turn);
    const track = ease((p - 0.05) / 0.95);
    const x = mix(259, 790, track), y = mix(138, 107, track) + 75 * lift;
    const width = mix(975, 670, ease(p * 1.52));
    const slope = mix(-58, 0, ease(p * 1.45));
    const dx = mix(49, 0, p), dy = mix(672, 710, p) - lift * 49;
    const depth = 1 - ease(p * 2.2);
    const fixed = pose(x + 15 * depth, y + 32 * depth, width, slope, dx, dy - 13 * depth);
    const rise = lift * (179 - p * 72);
    const moving = pose(x, y, width * cos - (dx / dy) * rise, slope * cos - rise, dx, dy);

    c.save();
    c.globalAlpha *= 1 - track;
    glow(c, 166, -58, 565, "#ef895c6a");
    glow(c, 86, 977, 886, "#80474f35");
    c.restore();
    c.save();
    c.translate(x + dx, y + dy + 22);
    c.transform(1, slope / width, 0, 0.17, 0, 0);
    glow(c, width / 2, 0, width * 0.75, "#000008e0");
    if (cos < 0) glow(c, width * cos / 2, 0, -width * cos * 0.75, "#000008e0");
    c.restore();

    c.save();
    place(c, fixed.multiply(pageUV));
    piece(c, atlas, recto);
    const shift = (1 - track) * 151;
    // Follow the cloth marker as the spine recentres. Cover its original
    // attachment using a neighbouring unprinted strip of the gilt edge.
    if (shift > 0.5) c.drawImage(atlas, 890, 782, 39, 32, 843, 783, 40, 32);
    c.save();
    c.clip(recto);
    c.globalAlpha *= 1 - ease((p - 0.48) / 0.52);
    c.fillStyle = gradient(c, 785, 0, 120 + 635 * Math.max(0, cos), 0, "#310d08a1", "#4d281c00");
    c.fillRect(785, 92, 712, 765);
    c.restore();
    c.translate(shift, 0);
    piece(c, atlas, ribbon);
    c.restore();

    const outside = cos > 0;
    const board = moving.multiply(outside ? coverUV : leftUV);
    if (Math.abs(cos) > 0.002) {
      c.save();
      place(c, board);
      if (outside) piece(c, cover, face, lift * 0.28);
      else piece(c, atlas, verso, lift * 0.26);
      c.restore();
    }
    // The gold edge is attached to the two actual outer corners, including
    // the perspective in the cover photograph.
    const a = board.transformPoint(outside ? { x: 1233, y: 91 } : { x: 133, y: 117 });
    const b = board.transformPoint(outside ? { x: 1360, y: 706 } : { x: 123, y: 810 });
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.lineWidth = lift * 5 + 0.1;
    c.strokeStyle = `rgba(229,183,108,${lift})`;
    c.stroke();
  };
}

// The sculpted page has three hinges. The whale is bound at the tail,
// the sea at the feet of the waves, and the star chart behind both.
const ground = `M164 654 L241 644 L241 682 L310 704 L336 691
  Q423 724 501 730 L568 724 L562 740 Q702 730 783 793
  Q898 724 1029 745 L997 714 L1054 721 L1061 696 L1116 752
  L1102 716 L1164 697 Q1252 651 1368 635 L1424 548`;
const crest = `M164 654 C183 605 145 590 207 549 Q272 514 294 558
  Q337 505 396 487 C466 441 571 455 538 509 Q531 517 518 509
  Q530 466 482 505 Q524 507 566 509 Q626 511 677 551
  Q742 540 785 594 Q834 540 868 541
  Q825 507 824 546 Q811 558 801 534 C751 545 768 421 925 503
  Q938 502 960 514 Q1003 509 1047 528
  Q1076 509 1107 531 L1104 495 L1088 482 L1121 454
  Q1150 430 1188 432 Q1176 403 1161 414
  C1118 440 1127 333 1263 417 Q1376 420 1351 517 Q1397 493 1424 548`;
const whale = `M319 142 Q316 115 345 112 Q359 104 405 124
  L470 146 Q492 144 517 164 L573 188 Q601 188 622 207
  Q707 247 733 270 C803 274 832 294 854 319 Q815 300 798 310
  C943 393 1054 402 1122 456 L1172 489 L1115 510
  C1085 471 1007 478 941 512 C916 480 818 447 791 477 L775 511
  Q710 497 652 471 Q654 520 678 552 L640 537 Q596 499 590 470
  L570 429 L510 372 Q484 388 453 415 Q435 431 409 420
  C374 429 361 445 326 452 Q279 460 247 502 Q207 544 217 480
  Q232 434 284 395 Q308 371 332 363 Q349 345 374 345
  C399 320 413 337 452 314 C380 245 326 170 319 142 Z`;
const sky = `M0 0 H1586 V505 L1380 492 Q1372 406 1263 411
  C1122 319 1098 443 1165 425 L1119 466 L892 415 L512 241
  L484 326 L379 370 L310 399 L242 464 L184 490 L0 530 Z`;
const foot = `L1457 555 L1569 867 Q1573 885 1550 885 L915 882
  Q927 934 982 937 Q1028 939 1069 973 L1030 965 L1038 983
  Q998 955 937 950 Q883 946 866 879 L845 879 Q782 910 715 879
  L28 886 Q9 884 14 867 L149 566 L165 561 Z`;

// Project horizontal strips of the open book onto its receding plane.
// The two outer edges are closer to the camera at the foot of the page.
function pagePlane(atlas: HTMLImageElement) {
  const paper = surface(1586, 992);
  const mask = new Path2D(right);
  mask.addPath(new Path2D(left));
  piece(paper, atlas, mask);
  piece(paper, atlas, new Path2D(bookmark));
  return (c: Brush, tilt: number, contact: number) => {
    const top = mix(106, 552, tilt);
    const height = mix(710, 260, tilt);
    const step = 6;
    // As the thicker fore-edge appears it carries its own cloth marker.
    for (let row = 94; row < 972 - 150 * contact; row += step) {
      const depth = (row - 106) / 710;
      const width = 1 + (0.145 * depth - 0.03) * tilt;
      const x = 790 - 6 * tilt - 790 * width;
      c.drawImage(paper.canvas, 0, row, 1586, step + 1,
        x, top + depth * height, 1586 * width, (step + 1) * height / 710);
    }
  };
}

export function sculptureMotion({ atlas, sculpture }: BookArt) {
  if (!sculpture) return null;
  const page = pagePlane(atlas);
  const lower = new Path2D(ground + foot);
  const block = surface(1586, 992);
  piece(block, sculpture, lower);
  // Let the stack of leaves emerge beneath the tilting sheet. Soft contact
  // is confined to blank paper, keeping both the lettering and gilt crisp.
  block.globalCompositeOperation = "destination-in";
  block.fillStyle = gradient(block, 0, 711, 0, 55, "#ffffff00", "#fff");
  block.fillRect(0, 0, 1586, 992);
  const sea = new Path2D(crest + " V810 H164 Z");
  const cut = new Path2D(ground + " V0 H164 Z");
  const animal = new Path2D(whale);
  // A soft boundary around the sky keeps the unprinted margins continuous
  // on screens wider than the original drawing.
  const orbit = surface(1586, 552);
  piece(orbit, sculpture, new Path2D(sky));
  orbit.globalCompositeOperation = "destination-in";
  orbit.fillStyle = gradient(orbit, 0, 0, 134, 0, "#ffffff00", "#fff");
  orbit.fillRect(0, 0, 1586, 552);
  orbit.fillStyle = gradient(orbit, 1586, 0, -185, 0, "#ffffff00", "#fff");
  orbit.fillRect(0, 0, 1586, 552);
  orbit.fillStyle = gradient(orbit, 0, 0, 0, 45, "#ffffff00", "#fff");
  orbit.fillRect(0, 0, 1586, 552);
  orbit.fillStyle = gradient(orbit, 0, 496, 0, -115, "#ffffff00", "#fff");
  orbit.fillRect(0, 0, 1586, 552);
  return (c: Brush, p: number) => {
    const tilt = ease(p / 0.74);
    const waveAngle = (Math.PI / 2) * ease((p - 0.05) / 0.84);
    const whaleAngle = (Math.PI / 2) * ease((p - 0.15) / 0.85);
    const seaHeight = 0.2 + 0.8 * Math.sin(waveAngle);
    const whaleHeight = 0.24 + 0.76 * Math.sin(whaleAngle);
    const hinge = mix(486, 647, tilt);
    const contact = ease((p - 0.47) / 0.12);
    const back = () => {
      c.translate(1132, hinge - 165 * seaHeight);
      c.transform(1, 0, 0.22 * Math.cos(whaleAngle), whaleHeight, 0, 0);
      c.translate(-1132, -482);
    };

    // The rings emerge behind the book. Their bottom edge is hidden
    // inside the whale, so the two prints share the same hinge.
    c.save();
    c.globalAlpha *= ease((p - 0.32) / 0.41);
    glow(c, 234, -27, 446, "#89543281");
    glow(c, 228, 1034, 670, "#89534a53");
    back();
    c.drawImage(orbit.canvas, 0, 0);
    c.restore();
    c.save();
    c.translate(785, mix(810, 872, tilt));
    c.scale(1, 0.12);
    glow(c, 0, 0, 990, "#000004ee");
    c.restore();
    page(c, tilt, contact);
    if (contact) {
      c.save();
      c.globalAlpha *= contact;
      const depth = ease((p - 0.47) / 0.28);
      c.translate(784, 755);
      c.scale(mix(0.93, 1, depth), mix(0.46, 1, depth));
      c.translate(-784, -755);
      c.drawImage(block.canvas, 0, 0);
      c.globalAlpha *= ease((p - 0.65) / 0.16);
      piece(c, sculpture, lower);
      c.restore();
    }

    // Position the whale behind the breakers. Its right hinge travels
    // with the rear of the wave, leaving the tail on the front panel.
    c.save();
    c.globalAlpha *= ease((p - 0.15) / 0.23);
    back();
    piece(c, sculpture, animal, 0.45 * Math.cos(whaleAngle));
    c.restore();

    c.save();
    c.globalAlpha *= ease((p - 0.06) / 0.18);
    c.translate(790, hinge);
    c.transform(1, 0, -0.12 * Math.cos(waveAngle), seaHeight, 0, 0);
    c.translate(-790, -647);
    c.clip(cut);
    piece(c, sculpture, sea, 0.36 * Math.cos(waveAngle));
    c.restore();
  };
}
