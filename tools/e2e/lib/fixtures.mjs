import { deflateSync } from "node:zlib";

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

export function createPngBuffer({ width = 64, height = 64, rgb = [176, 42, 74] } = {}) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowStride = 1 + width * 3;
  const raw = Buffer.alloc(rowStride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 3;
      raw[px] = rgb[0];
      raw[px + 1] = rgb[1];
      raw[px + 2] = rgb[2];
    }
  }

  const compressed = deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// Valid 1x1 JPEG image (286 bytes)
const TINY_JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

export function createJpegBuffer() {
  return Buffer.from(TINY_JPEG_BASE64, "base64");
}

export function buildXhsNoteFixtures(runTag = "e2e") {
  return [
    {
      noteId: `e2e_note_${runTag}_1`,
      title: `早八通勤托特包实测分享 (${runTag})`,
      content: "今天背了新买的轻量托特包去公司，13寸笔记本、水杯和雨伞全都能装下，肩带还不勒肩膀！\n#通勤好物 #托特包推荐 #打工人穿搭",
      author: "通勤研究所",
      likes: 1280,
      collects: 430,
      comments: 56,
      tags: ["通勤好物", "托特包推荐", "打工人穿搭"],
      url: `https://www.xiaohongshu.com/explore/660000000000000000000001?xsec_token=e2e_${runTag}_1`,
      images: [],
    },
    {
      noteId: `e2e_note_${runTag}_2`,
      title: `租房党桌面改造3件平价好物 (${runTag})`,
      content: "花不到两百块把出租屋书桌收拾得整整齐齐，柔和暖光台灯加上理线盒，下班回家幸福感拉满。\n#桌面改造 #租房好物",
      author: "暖居实验室",
      likes: 860,
      collects: 310,
      comments: 29,
      tags: ["桌面改造", "租房好物"],
      url: `https://www.xiaohongshu.com/explore/660000000000000000000002?xsec_token=e2e_${runTag}_2`,
      images: [],
    },
    {
      noteId: `e2e_note_${runTag}_3`,
      title: `夏夜冷泡茶配方合集 (${runTag})`,
      content: "白桃乌龙加气泡水，冰箱冷藏六小时，零糖清爽不腻，夏天带去工位刚刚好。\n#冷泡茶 #夏日饮品",
      author: "茶味日记",
      likes: 2150,
      collects: 980,
      comments: 112,
      tags: ["冷泡茶", "夏日饮品"],
      url: `https://www.xiaohongshu.com/explore/660000000000000000000003?xsec_token=e2e_${runTag}_3`,
      images: [],
    },
  ];
}

export const INVALID_XHS_INPUTS = [
  "hello world without url",
  "https://v.douyin.com/somevideo123",
  "https://www.xiaohongshu.com:8443/explore/660000000000000000000001",
  "https://www.xiaohongshu.com.evil.test/explore/660000000000000000000001",
];

export const BARE_XHS_URL_NO_TOKEN =
  "https://www.xiaohongshu.com/explore/000000000000000000000000";

export function buildLegacyLocalStorageSeed(runTag = "legacy") {
  const catId = `cat_${runTag}`;
  const post1Id = `leg_post_${runTag}_1`;
  const post2Id = `leg_post_${runTag}_2`;
  const savedId = `leg_saved_${runTag}_1`;

  return {
    "rednoter:categories": JSON.stringify([
      { id: catId, name: `迁移分类_${runTag}`, keywords: ["咖啡", "手冲"] },
    ]),
    "rednoter:imported-posts": JSON.stringify([
      {
        id: post1Id,
        title: `手冲咖啡新手必看风味指南 (${runTag})`,
        content: "水温控制在92度，闷蒸30秒，果酸更明亮。\n#手冲咖啡 #咖啡日常",
        author: "咖啡手记",
        likes: 321,
        tags: ["手冲咖啡", "咖啡日常"],
        images: [],
        url: "https://www.xiaohongshu.com/explore/660000000000000000000101",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
      {
        id: post2Id,
        title: `极简随行杯测评 (${runTag})`,
        content: "保温六小时不漏水，放进托特包正好。\n#好物分享",
        author: "杯具收藏家",
        likes: 145,
        tags: ["好物分享"],
        images: [],
        url: "https://www.xiaohongshu.com/explore/660000000000000000000102",
        createdAt: "2026-12-01T11:00:00.000Z",
      },
    ]),
    "rednoter:saved-posts": JSON.stringify([
      {
        id: savedId,
        title: `迁移收藏爆款文案 (${runTag})`,
        content: "三步搞定早八快速出门妆容，省下二十分钟睡眠时间。\n#早八妆容 #效率清单",
        author: "早安笔记",
        likes: 640,
        tags: ["早八妆容", "效率清单"],
        images: [],
        url: "https://www.xiaohongshu.com/explore/660000000000000000000103",
        createdAt: "2026-12-01T12:00:00.000Z",
      },
    ]),
  };
}
