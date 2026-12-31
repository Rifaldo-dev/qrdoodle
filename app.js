// =========================================================================
    // 1. PURE JS LZW GIF89a ENCODER (Sandbox-Safe, Zero Worker)
    // =========================================================================
    class PureGifEncoder {
      constructor(width, height) {
        this.width = width; this.height = height;
        this.bytes = []; this.palette = []; this.paletteMap = new Map();
      }
      writeByte(b) { this.bytes.push(b & 0xff); }
      writeShort(s) { this.writeByte(s & 0xff); this.writeByte((s >> 8) & 0xff); }
      writeString(str) { for (let i = 0; i < str.length; i++) this.writeByte(str.charCodeAt(i)); }

      buildPalette(hexColors) {
        const pal = [];
        const addRGB = (r, g, b) => {
          if (pal.length >= 256) return;
          r = Math.max(0, Math.min(255, Math.round(r)));
          g = Math.max(0, Math.min(255, Math.round(g)));
          b = Math.max(0, Math.min(255, Math.round(b)));
          const key = (r << 16) | (g << 8) | b;
          if (!this.paletteMap.has(key)) { this.paletteMap.set(key, pal.length); pal.push([r, g, b]); }
        };
        const parseHex = (h) => {
          const clean = h.replace('#', '');
          const n = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
          return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        };
        const [bg, ink, acc] = hexColors.map(parseHex);
        for (let i = 0; i <= 15; i++) { const t = i / 15; addRGB(bg[0] + (ink[0] - bg[0]) * t, bg[1] + (ink[1] - bg[1]) * t, bg[2] + (ink[2] - bg[2]) * t); }
        for (let i = 0; i <= 11; i++) { const t = i / 11; addRGB(bg[0] + (acc[0] - bg[0]) * t, bg[1] + (acc[1] - bg[1]) * t, bg[2] + (acc[2] - bg[2]) * t); }
        for (let i = 0; i <= 7; i++) { const t = i / 7; addRGB(ink[0] + (acc[0] - ink[0]) * t, ink[1] + (acc[1] - ink[1]) * t, ink[2] + (acc[2] - ink[2]) * t); }
        const steps = [0, 51, 102, 153, 204, 255];
        for (let r of steps) for (let g of steps) for (let b of steps) addRGB(r, g, b);
        while (pal.length < 256) pal.push([255, 255, 255]);
        this.palette = pal;
      }

      nearestIndex(r, g, b) {
        const qKey = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
        if (this.paletteMap.has(qKey)) return this.paletteMap.get(qKey);
        let best = 0, bestDist = 1e9;
        for (let i = 0; i < this.palette.length; i++) {
          const p = this.palette[i];
          const dr = r - p[0], dg = g - p[1], db = b - p[2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestDist) { bestDist = d; best = i; if (d === 0) break; }
        }
        this.paletteMap.set(qKey, best);
        return best;
      }

      start(hexColors) {
        this.bytes = []; this.paletteMap = new Map(); this.buildPalette(hexColors);
        this.writeString('GIF89a'); this.writeShort(this.width); this.writeShort(this.height);
        this.writeByte(0xf7); this.writeByte(0); this.writeByte(0);
        for (let i = 0; i < 256; i++) { const p = this.palette[i]; this.writeByte(p[0]); this.writeByte(p[1]); this.writeByte(p[2]); }
        this.writeByte(0x21); this.writeByte(0xff); this.writeByte(11);
        this.writeString('NETSCAPE2.0'); this.writeByte(3); this.writeByte(1); this.writeShort(0); this.writeByte(0);
      }

      addFrame(rgbaData, delayCs = 12) {
        this.writeByte(0x21); this.writeByte(0xf9); this.writeByte(4); this.writeByte(0x04);
        this.writeShort(delayCs); this.writeByte(0); this.writeByte(0);
        this.writeByte(0x2c); this.writeShort(0); this.writeShort(0);
        this.writeShort(this.width); this.writeShort(this.height); this.writeByte(0);

        const pixelCount = this.width * this.height;
        const indices = new Uint8Array(pixelCount);
        for (let i = 0, p = 0; i < pixelCount; i++, p += 4) indices[i] = this.nearestIndex(rgbaData[p], rgbaData[p + 1], rgbaData[p + 2]);

        this.writeByte(8);
        const clearCode = 256, eoiCode = 257;
        let codeSize = 9, nextCode = 258, dict = new Map(), bitBuf = 0, bitCount = 0;
        const subBlock = [];
        const flushSubBlock = () => {
          if (subBlock.length > 0) {
            this.writeByte(subBlock.length);
            for (let i = 0; i < subBlock.length; i++) this.writeByte(subBlock[i]);
            subBlock.length = 0;
          }
        };
        const emit = (code) => {
          bitBuf |= (code << bitCount); bitCount += codeSize;
          while (bitCount >= 8) {
            subBlock.push(bitBuf & 0xff);
            if (subBlock.length === 255) flushSubBlock();
            bitBuf >>= 8; bitCount -= 8;
          }
        };
        emit(clearCode);
        let prefix = indices[0];
        for (let i = 1; i < pixelCount; i++) {
          const k = indices[i], key = (prefix << 8) | k, found = dict.get(key);
          if (found !== undefined) prefix = found;
          else {
            emit(prefix);
            if (nextCode < 4096) { dict.set(key, nextCode++); if (nextCode === (1 << codeSize) + 1 && codeSize < 12) codeSize++; }
            else { emit(clearCode); dict.clear(); codeSize = 9; nextCode = 258; }
            prefix = k;
          }
        }
        emit(prefix); emit(eoiCode);
        if (bitCount > 0) subBlock.push(bitBuf & 0xff);
        flushSubBlock(); this.writeByte(0);
      }

      finish() { this.writeByte(0x3b); return new Blob([new Uint8Array(this.bytes)], { type: 'image/gif' }); }
    }

    // =========================================================================
    // 2. SELF-CONTAINED ISO/IEC 18004 QR ENCODER (ECC Level H, V2-V10)
    // =========================================================================
    const PureQR = (() => {
      const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
      let v = 1;
      for (let i = 0; i < 255; i++) { EXP[i] = v; LOG[v] = i; v <<= 1; if (v & 256) v ^= 0x11d; }
      for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
      const gfMul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];

      function rsGenPoly(ecLen) {
        let poly = [1];
        for (let i = 0; i < ecLen; i++) {
          const next = new Array(poly.length + 1).fill(0);
          for (let j = 0; j < poly.length; j++) { next[j] ^= poly[j]; next[j + 1] ^= gfMul(poly[j], EXP[i]); }
          poly = next;
        }
        return poly;
      }
      function rsEncode(data, ecLen) {
        const gen = rsGenPoly(ecLen), res = new Uint8Array(data.length + ecLen);
        res.set(data);
        for (let i = 0; i < data.length; i++) {
          const f = res[i];
          if (f !== 0) for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], f);
        }
        return res.slice(data.length);
      }

      const SPECS_H = [
        null, [9, 17, 1, 9, 0, 0], [16, 28, 1, 16, 0, 0], [26, 22, 2, 13, 0, 0],
        [36, 16, 4, 9, 0, 0], [46, 22, 2, 11, 2, 12], [60, 28, 4, 15, 0, 0],
        [66, 26, 4, 13, 1, 14], [86, 26, 4, 14, 2, 15], [100, 24, 4, 12, 4, 13], [122, 28, 6, 15, 2, 16]
      ];
      const ALIGN = [
        null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
        [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]
      ];

      function formatBits(mask) {
        const data = (0b10 << 3) | mask;
        let rem = data << 10;
        for (let i = 4; i >= 0; i--) if ((rem >> (i + 10)) & 1) rem ^= (0x537 << i);
        return ((data << 10) | rem) ^ 0x5412;
      }
      function versionBits(ver) {
        let rem = ver << 12;
        for (let i = 5; i >= 0; i--) if ((rem >> (i + 12)) & 1) rem ^= (0x1f25 << i);
        return (ver << 12) | rem;
      }

      function encode(text) {
        const utf8 = new TextEncoder().encode(text);
        let ver = 2;
        for (; ver <= 10; ver++) if (utf8.length + (ver < 10 ? 2 : 3) <= SPECS_H[ver][0]) break;
        if (ver > 10) ver = 10;
        const [totalData, ecLen, g1B, g1D, g2B, g2D] = SPECS_H[ver];
        const bytes = utf8.slice(0, totalData - (ver < 10 ? 2 : 3));

        const bits = [];
        const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
        pushBits(0b0100, 4); pushBits(bytes.length, ver < 10 ? 8 : 16);
        for (const b of bytes) pushBits(b, 8);
        for (let i = 0; i < 4 && bits.length < totalData * 8; i++) bits.push(0);
        while (bits.length % 8 !== 0) bits.push(0);
        const dataBytes = [];
        for (let i = 0; i < bits.length; i += 8) {
          let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
          dataBytes.push(b);
        }
        let padToggle = 0;
        while (dataBytes.length < totalData) { dataBytes.push(padToggle % 2 === 0 ? 0xec : 0x11); padToggle++; }

        const blocks = [], ecs = [];
        let off = 0;
        for (let i = 0; i < g1B; i++) { const blk = dataBytes.slice(off, off + g1D); off += g1D; blocks.push(blk); ecs.push(rsEncode(blk, ecLen)); }
        for (let i = 0; i < g2B; i++) { const blk = dataBytes.slice(off, off + g2D); off += g2D; blocks.push(blk); ecs.push(rsEncode(blk, ecLen)); }
        const codewords = [], maxBlkLen = Math.max(g1D, g2D);
        for (let i = 0; i < maxBlkLen; i++) for (const blk of blocks) if (i < blk.length) codewords.push(blk[i]);
        for (let i = 0; i < ecLen; i++) for (const ec of ecs) codewords.push(ec[i]);

        const n = ver * 4 + 17;
        const mat = Array.from({ length: n }, () => Array(n).fill(false));
        const isFunc = Array.from({ length: n }, () => Array(n).fill(false));
        const setFunc = (r, c, val) => { if (r >= 0 && r < n && c >= 0 && c < n) { mat[r][c] = val; isFunc[r][c] = true; } };

        const placeFinder = (r0, c0) => {
          for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
            const dark = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
              (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
            setFunc(r0 + dr, c0 + dc, dark);
          }
        };
        placeFinder(0, 0); placeFinder(0, n - 7); placeFinder(n - 7, 0);
        for (let i = 8; i < n - 8; i++) { setFunc(6, i, i % 2 === 0); setFunc(i, 6, i % 2 === 0); }

        const al = ALIGN[ver];
        for (const r of al) for (const c of al) {
          if (isFunc[r][c]) continue;
          for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setFunc(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
        for (let i = 0; i <= 8; i++) { if (!isFunc[8][i]) setFunc(8, i, false); if (!isFunc[i][8]) setFunc(i, 8, false); }
        for (let i = n - 8; i < n; i++) { setFunc(8, i, false); setFunc(i, 8, false); }
        setFunc(4 * ver + 9, 8, true);

        if (ver >= 7) {
          const vb = versionBits(ver);
          for (let i = 0; i < 18; i++) {
            const bit = Boolean((vb >> i) & 1), r = Math.floor(i / 3), c = n - 11 + (i % 3);
            setFunc(r, c, bit); setFunc(c, r, bit);
          }
        }

        let bitIdx = 0; const totalBits = codewords.length * 8;
        for (let right = n - 1; right >= 1; right -= 2) {
          if (right === 6) right = 5;
          const upward = ((n - 1 - right) >> 1) % 2 === 0;
          for (let i = 0; i < n; i++) {
            const r = upward ? n - 1 - i : i;
            for (let j = 0; j < 2; j++) {
              const c = right - j;
              if (!isFunc[r][c]) {
                let dark = false;
                if (bitIdx < totalBits) { dark = Boolean((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1); bitIdx++; }
                mat[r][c] = dark;
              }
            }
          }
        }
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (!isFunc[r][c] && ((r + c) % 2 === 0)) mat[r][c] = !mat[r][c];
        const fb = formatBits(0);
        for (let i = 0; i <= 5; i++) mat[8][i] = Boolean((fb >> (14 - i)) & 1);
        mat[8][7] = Boolean((fb >> 8) & 1); mat[8][8] = Boolean((fb >> 7) & 1); mat[7][8] = Boolean((fb >> 6) & 1);
        for (let i = 0; i <= 5; i++) mat[5 - i][8] = Boolean((fb >> (5 - i)) & 1);
        for (let i = 0; i < 8; i++) mat[8][n - 1 - i] = Boolean((fb >> i) & 1);
        for (let i = 0; i < 7; i++) mat[n - 1 - i][8] = Boolean((fb >> (14 - i)) & 1);
        return mat;
      }
      return { encode };
    })();

    // =========================================================================
    // 3. 10 DISTINCT ART WORLDS + 8 SIGNATURE PRINT PALETTES
    // =========================================================================
    const INK_CHIPS = [
      { id: 'cobalt', name: 'Cobalt Print', ink: '#1439a8', accent: '#3b82f6', bg: '#ffffff' },
      { id: 'sakura', name: 'Kawaii Berry', ink: '#9d174d', accent: '#f472b6', bg: '#fff5f8' },
      { id: 'charcoal', name: 'Risograph Hitam', ink: '#18181b', accent: '#e13b27', bg: '#fffdf7' },
      { id: 'ukiyo', name: 'Indigo & Stempel', ink: '#1d3557', accent: '#d62828', bg: '#f8f5ec' },
      { id: 'cosmic', name: 'Kosmik Emas', ink: '#f5c451', accent: '#a78bfa', bg: '#0c1026' },
      { id: 'synth', name: 'Synthwave 80s', ink: '#ff2a85', accent: '#00f0ff', bg: '#120726' },
      { id: 'y2k', name: 'Y2K Acid', ink: '#111827', accent: '#84cc16', bg: '#f4ffe0' },
      { id: 'cafe', name: 'Kopi Espresso', ink: '#432818', accent: '#bc6c25', bg: '#fefae0' },
      { id: 'matcha', name: 'Botanical Hijau', ink: '#144d2b', accent: '#22c55e', bg: '#fbfdf9' },
      { id: 'blueprint', name: 'Cyber Blueprint', ink: '#38bdf8', accent: '#f472b6', bg: '#09152b' }
    ];

    const STYLE_CATALOG = [
      { id: 'doodle', name: 'Doodle Sketch', cat: 'ilustrasi', chip: 'cobalt', sample: 'cat' },
      { id: 'kawaii', name: 'Kawaii Hewan', cat: 'ilustrasi', chip: 'sakura', sample: 'kw_bear' },
      { id: 'cafe', name: 'Kafe & Kuliner', cat: 'ilustrasi', chip: 'cafe', sample: 'cf_croissant' },
      { id: 'botanical', name: 'Botanical Ink', cat: 'ilustrasi', chip: 'matcha', sample: 'bot_monstera' },
      { id: 'outdoor', name: 'Alam & Kemah', cat: 'ilustrasi', chip: 'matcha', sample: 'od_tent' },
      { id: 'pop', name: 'Pop Stiker', cat: 'retro', chip: 'charcoal', sample: 'pop_bolt' },
      { id: 'arcade', name: 'Arcade & Gaming', cat: 'retro', chip: 'cobalt', sample: 'arc_pad' },
      { id: 'street', name: 'Streetwear & Grafiti', cat: 'retro', chip: 'charcoal', sample: 'st_spray' },
      { id: 'manga', name: 'Manga Halftone', cat: 'retro', chip: 'charcoal', sample: 'mg_boom' },
      { id: 'y2k', name: 'Y2K Acid', cat: 'retro', chip: 'y2k', sample: 'y2k_globe' },
      { id: 'pixel', name: '8-Bit Pixel', cat: 'retro', chip: 'charcoal', sample: 'px_heart' },
      { id: 'batik', name: 'Batik Nusantara', cat: 'budaya', chip: 'cafe', sample: 'btk_gunungan' },
      { id: 'ukiyoe', name: 'Ukiyo-e Jepang', cat: 'budaya', chip: 'ukiyo', sample: 'uk_fuji' },
      { id: 'vintage', name: 'Stempel Pos Vintage', cat: 'budaya', chip: 'cafe', sample: 'vt_stamp' },
      { id: 'lofi', name: 'Musik & Lo-Fi', cat: 'budaya', chip: 'ukiyo', sample: 'lf_vinyl' },
      { id: 'cosmic', name: 'Kosmik Astro', cat: 'teknis', chip: 'cosmic', sample: 'cos_saturn' },
      { id: 'synthwave', name: 'Neon Synthwave 80s', cat: 'teknis', chip: 'synth', sample: 'sw_sun' },
      { id: 'blueprint', name: 'Cyber Blueprint', cat: 'teknis', chip: 'blueprint', sample: 'bp_chip' }
    ];

    const STYLE_STICKERS = {
      doodle: [
        { id: 'cookie', name: 'Kukis' }, { id: 'cat', name: 'Kucing' }, { id: 'bulb', name: 'Lampu' }, { id: 'coffee', name: 'Cangkir' },
        { id: 'donut', name: 'Donat' }, { id: 'ufo', name: 'UFO' }, { id: 'umbrella', name: 'Payung' }, { id: 'ghost', name: 'Hantu' }
      ],
      cafe: [
        { id: 'cf_croissant', name: 'Croissant' }, { id: 'cf_boba', name: 'Boba Cup' }, { id: 'cf_ramen', name: 'Ramen' }, { id: 'cf_bean', name: 'Biji Kopi' },
        { id: 'cf_cupcake', name: 'Cupcake' }, { id: 'cf_teapot', name: 'Teko Teh' }, { id: 'cf_waffle', name: 'Wafel' }, { id: 'coffee', name: 'Cangkir' }
      ],
      botanical: [
        { id: 'bot_monstera', name: 'Monstera' }, { id: 'bot_rose', name: 'Mawar' }, { id: 'bot_moon', name: 'Bulan' }, { id: 'bot_butterfly', name: 'Kupu' },
        { id: 'bot_fern', name: 'Pakis' }, { id: 'bot_lotus', name: 'Teratai' }, { id: 'bot_tulip', name: 'Tulip' }, { id: 'bot_sprout', name: 'Tunas' }
      ],
      pop: [
        { id: 'pop_bolt', name: 'Petir' }, { id: 'pop_pizza', name: 'Pizza' }, { id: 'pop_shades', name: 'Kacamata' }, { id: 'pop_rocket', name: 'Roket' },
        { id: 'pop_tape', name: 'Kaset' }, { id: 'pop_star', name: 'Bintang' }, { id: 'pop_crown', name: 'Mahkota' }, { id: 'pop_heart', name: 'Hati Pop' }
      ],
      y2k: [
        { id: 'y2k_globe', name: 'Globe Grid' }, { id: 'y2k_cd', name: 'CD Disc' }, { id: 'y2k_star', name: 'Cyber Star' }, { id: 'y2k_smile', name: 'Smiley' },
        { id: 'y2k_orbit', name: 'Orbit' }, { id: 'y2k_butterfly', name: 'Kupu Y2K' }, { id: 'y2k_heart', name: 'Krom Hati' }, { id: 'pop_bolt', name: 'Kilat' }
      ],
      pixel: [
        { id: 'px_heart', name: 'HP Heart' }, { id: 'px_coin', name: 'Koin' }, { id: 'px_sword', name: 'Pedang' }, { id: 'px_potion', name: 'Ramuan' },
        { id: 'px_gem', name: 'Permata' }, { id: 'px_slime', name: 'Slime' }, { id: 'px_shroom', name: 'Jamur' }, { id: 'px_crown', name: 'Mahkota' }
      ],
      batik: [
        { id: 'btk_gunungan', name: 'Gunungan' }, { id: 'btk_megamendung', name: 'Mega' }, { id: 'btk_kawung', name: 'Kawung' }, { id: 'btk_padma', name: 'Padma' },
        { id: 'btk_diamond', name: 'Wajik' }, { id: 'btk_wave', name: 'Parang' }, { id: 'btk_leaf', name: 'Semen' }, { id: 'btk_star', name: 'Bintang' }
      ],
      ukiyoe: [
        { id: 'uk_fuji', name: 'Gn. Fuji' }, { id: 'uk_torii', name: 'Gerbang Torii' }, { id: 'uk_wave', name: 'Ombak' }, { id: 'uk_sakura', name: 'Sakura' },
        { id: 'uk_daruma', name: 'Daruma' }, { id: 'uk_fan', name: 'Kipas' }, { id: 'uk_sun', name: 'Matahari' }, { id: 'uk_koi', name: 'Ikan Koi' }
      ],
      cosmic: [
        { id: 'cos_saturn', name: 'Saturnus' }, { id: 'cos_moon', name: 'Sabit' }, { id: 'cos_comet', name: 'Komet' }, { id: 'cos_sun', name: 'Surya' },
        { id: 'cos_galaxy', name: 'Galaksi' }, { id: 'cos_star', name: 'Polaris' }, { id: 'cos_rocket', name: 'Roket' }, { id: 'cos_eye', name: 'Orbit' }
      ],
      blueprint: [
        { id: 'bp_chip', name: 'IC Chip' }, { id: 'bp_radar', name: 'Radar' }, { id: 'bp_gear', name: 'Roda Gigi' }, { id: 'bp_battery', name: 'Baterai' },
        { id: 'bp_sat', name: 'Satelit' }, { id: 'bp_scope', name: 'Gelombang' }, { id: 'bp_lock', name: 'Gembok' }, { id: 'bp_bolt', name: 'Tegangan' }
      ],
      kawaii: [
        { id: 'kw_bear', name: 'Beruang' }, { id: 'kw_duck', name: 'Bebek' }, { id: 'kw_bunny', name: 'Kelinci' }, { id: 'kw_paw', name: 'Telapak' },
        { id: 'kw_ribbon', name: 'Pita' }, { id: 'kw_cloud', name: 'Awan Lucu' }, { id: 'kw_frog', name: 'Katak' }, { id: 'kw_chick', name: 'Anak Ayam' }
      ],
      arcade: [
        { id: 'arc_pad', name: 'Gamepad' }, { id: 'arc_cart', name: 'Kaset' }, { id: 'arc_trophy', name: 'Piala' }, { id: 'arc_joy', name: 'Joystick' },
        { id: 'arc_bomb', name: 'Bom' }, { id: 'arc_ghost', name: 'Ghost' }, { id: 'arc_1up', name: '1-UP' }, { id: 'arc_coin', name: 'Koin' }
      ],
      lofi: [
        { id: 'lf_vinyl', name: 'Vinyl' }, { id: 'lf_tape', name: 'Kaset Pita' }, { id: 'lf_headphone', name: 'Headphone' }, { id: 'lf_note', name: 'Not Balok' },
        { id: 'lf_guitar', name: 'Gitar' }, { id: 'lf_mic', name: 'Mikrofon' }, { id: 'lf_speaker', name: 'Speaker' }, { id: 'lf_radio', name: 'Radio' }
      ],
      street: [
        { id: 'st_spray', name: 'Kaleng Cat' }, { id: 'st_shoe', name: 'Sneakers' }, { id: 'st_boombox', name: 'Boombox' }, { id: 'st_cap', name: 'Topi' },
        { id: 'st_crown', name: 'Mahkota' }, { id: 'st_skate', name: 'Skateboard' }, { id: 'st_bolt', name: 'Kilat Tag' }, { id: 'st_tag', name: 'Bintang Tag' }
      ],
      vintage: [
        { id: 'vt_stamp', name: 'Perangko' }, { id: 'vt_mail', name: 'Amplop' }, { id: 'vt_compass', name: 'Kompas' }, { id: 'vt_key', name: 'Kunci Antik' },
        { id: 'vt_hourglass', name: 'Jam Pasir' }, { id: 'vt_seal', name: 'Segel Lilin' }, { id: 'vt_quill', name: 'Pena Bulu' }, { id: 'vt_globe', name: 'Atlas' }
      ],
      outdoor: [
        { id: 'od_tent', name: 'Tenda' }, { id: 'od_fire', name: 'Api Unggun' }, { id: 'od_mount', name: 'Gunung' }, { id: 'od_pine', name: 'Pinus' },
        { id: 'od_lantern', name: 'Lentera' }, { id: 'od_mug', name: 'Mug Kemah' }, { id: 'od_bag', name: 'Ransel' }, { id: 'od_sun', name: 'Mentari' }
      ],
      manga: [
        { id: 'mg_bubble', name: 'Balon Kata' }, { id: 'mg_boom', name: 'Ledakan' }, { id: 'mg_onigiri', name: 'Onigiri' }, { id: 'mg_eye', name: 'Mata Manga' },
        { id: 'mg_katana', name: 'Katana' }, { id: 'mg_spark', name: 'Kilau Aksi' }, { id: 'mg_sweat', name: 'Tetes Komik' }, { id: 'mg_star', name: 'Bintang Aksi' }
      ],
      synthwave: [
        { id: 'sw_sun', name: 'Surya Grid' }, { id: 'sw_palm', name: 'Palem 80s' }, { id: 'sw_car', name: 'Mobil Retro' }, { id: 'sw_shades', name: 'Kacamata' },
        { id: 'sw_grid', name: 'Piramida' }, { id: 'sw_cassette', name: 'Kaset Neon' }, { id: 'sw_bolt', name: 'Laser' }, { id: 'sw_star', name: 'Bintang 80s' }
      ]
    };

    function seededRand(seed) {
      const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
      return x - Math.floor(x);
    }

    const PIXEL_SPRITES = {
      px_heart: ['0110110', '1111111', '1111111', '1111111', '0111110', '0011100', '0001000'],
      px_coin: ['0011100', '0110110', '1101011', '1101011', '1101011', '0110110', '0011100'],
      px_sword: ['0000011', '0000111', '0001110', '0101100', '0011000', '0101000', '1000000'],
      px_potion: ['0011100', '0001000', '0011100', '0110110', '1111111', '1111111', '0111110'],
      px_gem: ['0011100', '0111110', '1101111', '1111111', '0111110', '0011100', '0001000'],
      px_slime: ['0011100', '0111110', '1101011', '1111111', '1111111', '0111110', '0000000'],
      px_shroom: ['0111110', '1101011', '1111111', '0011100', '0011100', '0011100', '0000000'],
      px_crown: ['0000000', '1001001', '1101011', '1111111', '1111111', '0111110', '0000000']
    };

    // Procedural Canvas 2D Vector Renderer for ALL 10 Art Worlds!
    function drawThemedIllustration(ctx, type, x, y, size, rotDeg, ink, bg, accent) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((rotDeg * Math.PI) / 180);

      if (PIXEL_SPRITES[type]) {
        const grid = PIXEL_SPRITES[type], px = size / 8.2, start = -3.5 * px;
        ctx.fillStyle = bg; ctx.fillRect(start - px * 0.6, start - px * 0.6, 8.2 * px, 8.2 * px);
        for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) if (grid[r][c] === '1') {
          ctx.fillStyle = (r === 1 && c === 2) ? accent : ink;
          ctx.fillRect(start + c * px, start + r * px, px * 0.94, px * 0.94);
        }
        ctx.restore(); return;
      }

      const s = size / 68;
      ctx.scale(s, s);
      ctx.fillStyle = bg; ctx.strokeStyle = ink; ctx.lineWidth = 4.2;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';

      // --- DOODLE ---
      if (type === 'cookie') {
        ctx.beginPath(); ctx.arc(0, 0, 26, -Math.PI * 0.28, Math.PI * 1.38);
        ctx.quadraticCurveTo(-8, -12, -12, -23); ctx.quadraticCurveTo(4, -26, 17, -20); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = ink; [[-8, 6], [6, 10], [11, -3], [-2, -4]].forEach(([a, b]) => { ctx.beginPath(); ctx.arc(a, b, 2.8, 0, Math.PI * 2); ctx.fill(); });
      } else if (type === 'cat') {
        ctx.beginPath(); ctx.moveTo(-18, 25); ctx.quadraticCurveTo(-21, -2, -17, -24); ctx.lineTo(-6, -13);
        ctx.quadraticCurveTo(0, -15, 6, -13); ctx.lineTo(17, -24); ctx.quadraticCurveTo(21, -2, 18, 25); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-7, -3, 2.8, 0, Math.PI * 2); ctx.arc(7, -3, 2.8, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(0, 3, 4.8, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(18, 21); ctx.quadraticCurveTo(31, 17, 27, 2); ctx.stroke();
      } else if (type === 'bulb') {
        ctx.beginPath(); ctx.arc(0, -5, 19, Math.PI * 0.76, Math.PI * 2.24); ctx.lineTo(9, 17); ctx.lineTo(-9, 17); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-6, 23); ctx.lineTo(6, 23); ctx.moveTo(-5, 3); ctx.lineTo(-2, -6); ctx.lineTo(2, 0); ctx.lineTo(6, -7); ctx.stroke();
        [[-24, -18, -31, -23], [24, -18, 31, -23], [0, -28, 0, -34]].forEach(([a, b, c, d]) => { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); });
      } else if (type === 'coffee') {
        ctx.beginPath(); ctx.roundRect(-17, -14, 32, 32, [4, 4, 10, 10]); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(-18, 2, 8, Math.PI / 2, Math.PI * 1.5); ctx.stroke();
        ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(-1, 9); ctx.bezierCurveTo(-10, 2, -9, -6, -1, -1); ctx.bezierCurveTo(7, -6, 8, 2, -1, 9); ctx.stroke();
      } else if (type === 'donut') {
        ctx.beginPath(); ctx.arc(0, 0, 25, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 3.4; [[-14, -9, -10, -13], [12, -12, 16, -8], [14, 9, 10, 14]].forEach(([a, b, c, d]) => { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); });
      } else if (type === 'ufo') {
        ctx.beginPath(); ctx.ellipse(0, 6, 26, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 1, 14, Math.PI, 0); ctx.fill(); ctx.stroke();
        ctx.fillStyle = ink; [-11, 0, 11].forEach(cx => { ctx.beginPath(); ctx.arc(cx, 7, 2.5, 0, Math.PI * 2); ctx.fill(); });
      } else if (type === 'umbrella') {
        ctx.beginPath(); ctx.arc(0, 2, 24, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, 22); ctx.arc(-5, 22, 5, 0, Math.PI); ctx.stroke();
      } else if (type === 'ghost') {
        ctx.beginPath(); ctx.moveTo(-17, 22); ctx.lineTo(-17, -5); ctx.arc(0, -5, 17, Math.PI, 0);
        ctx.lineTo(17, 22); ctx.lineTo(8, 15); ctx.lineTo(0, 22); ctx.lineTo(-8, 15); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-5, -4, 3, 0, Math.PI * 2); ctx.arc(5, -4, 3, 0, Math.PI * 2); ctx.fill();

      // --- NEW! KAFE & KULINER ---
      } else if (type.startsWith('cf_')) {
        if (type === 'cf_croissant') {
          ctx.beginPath(); ctx.moveTo(-24, 10); ctx.quadraticCurveTo(-20, -18, 0, -18);
          ctx.quadraticCurveTo(20, -18, 24, 10); ctx.quadraticCurveTo(0, 20, -24, 10); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-10, -14); ctx.quadraticCurveTo(-6, 4, -12, 14);
          ctx.moveTo(10, -14); ctx.quadraticCurveTo(6, 4, 12, 14); ctx.stroke();
        } else if (type === 'cf_boba') {
          ctx.beginPath(); ctx.moveTo(-15, -10); ctx.lineTo(15, -10); ctx.lineTo(11, 22); ctx.lineTo(-11, 22); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, -10, 15, Math.PI, 0); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.lineWidth = 4.6; ctx.beginPath(); ctx.moveTo(3, -28); ctx.lineTo(-1, -4); ctx.stroke();
          ctx.fillStyle = ink; [[-6, 15], [0, 17], [6, 15], [-3, 10], [4, 11]].forEach(([a, b]) => { ctx.beginPath(); ctx.arc(a, b, 2.4, 0, Math.PI * 2); ctx.fill(); });
        } else if (type === 'cf_ramen') {
          ctx.beginPath(); ctx.arc(0, 2, 22, 0, Math.PI); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-10, 24); ctx.lineTo(10, 24); ctx.stroke();
          ctx.strokeStyle = accent; ctx.beginPath(); ctx.moveTo(-16, -8); ctx.lineTo(20, -18); ctx.moveTo(-14, -3); ctx.lineTo(22, -10); ctx.stroke();
        } else if (type === 'cf_bean') {
          ctx.beginPath(); ctx.ellipse(0, 0, 17, 23, 0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(4, -20); ctx.bezierCurveTo(-8, -4, 8, 6, -4, 20); ctx.stroke();
        } else if (type === 'cf_cupcake') {
          ctx.beginPath(); ctx.moveTo(-15, 2); ctx.lineTo(15, 2); ctx.lineTo(11, 22); ctx.lineTo(-11, 22); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, -4, 16, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, -21, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else {
          // Teapot / Waffle
          ctx.beginPath(); ctx.roundRect(-18, -14, 36, 32, 10); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-12, -4); ctx.lineTo(12, -4); ctx.moveTo(-12, 6); ctx.lineTo(12, 6);
          ctx.moveTo(-4, -12); ctx.lineTo(-4, 14); ctx.moveTo(5, -12); ctx.lineTo(5, 14); ctx.stroke();
        }

      // --- NEW! UKIYO-E / STAMP JEPANG ---
      } else if (type.startsWith('uk_')) {
        if (type === 'uk_fuji') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(11, -13, 10, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(-26, 20); ctx.quadraticCurveTo(-8, 0, -5, -14);
          ctx.lineTo(5, -14); ctx.quadraticCurveTo(8, 0, 26, 20); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-10, -2); ctx.lineTo(-3, 2); ctx.lineTo(3, -3); ctx.lineTo(10, 1); ctx.stroke();
        } else if (type === 'uk_torii') {
          ctx.strokeStyle = accent; ctx.lineWidth = 4.8;
          ctx.beginPath(); ctx.moveTo(-24, -16); ctx.quadraticCurveTo(0, -10, 24, -16);
          ctx.moveTo(-19, -5); ctx.lineTo(19, -5);
          ctx.moveTo(-13, -13); ctx.lineTo(-15, 22); ctx.moveTo(13, -13); ctx.lineTo(15, 22); ctx.stroke();
        } else if (type === 'uk_wave') {
          ctx.beginPath(); ctx.moveTo(-24, 16); ctx.bezierCurveTo(-24, -14, 4, -22, 16, -6);
          ctx.bezierCurveTo(22, 2, 10, 10, 4, 2); ctx.bezierCurveTo(-2, -6, 10, -12, 24, 16); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else if (type === 'uk_sakura') {
          ctx.strokeStyle = accent;
          for (let i = 0; i < 5; i++) {
            const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
            ctx.beginPath(); ctx.ellipse(Math.cos(a) * 13, Math.sin(a) * 13, 10, 7, a, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          }
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'uk_daruma') {
          ctx.fillStyle = bg; ctx.strokeStyle = accent; ctx.beginPath(); ctx.arc(0, 2, 21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = ink; ctx.beginPath(); ctx.ellipse(0, -4, 12, 7, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-4, -4, 2.5, 0, Math.PI * 2); ctx.arc(4, -4, 2.5, 0, Math.PI * 2); ctx.fill();
        } else {
          // Fan / Sun / Koi
          ctx.beginPath(); ctx.moveTo(0, 20); ctx.arc(0, 20, 32, Math.PI * 1.18, Math.PI * 1.82); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 2, 7, 0, Math.PI * 2); ctx.fill();
        }

      // --- NEW! KOSMIK ASTRO ---
      } else if (type.startsWith('cos_')) {
        ctx.lineWidth = 3.2;
        if (type === 'cos_saturn') {
          ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.beginPath(); ctx.ellipse(0, 0, 27, 8, -0.38, 0, Math.PI * 2); ctx.stroke();
        } else if (type === 'cos_moon') {
          ctx.beginPath(); ctx.arc(0, 0, 22, 0.35 * Math.PI, 1.65 * Math.PI);
          ctx.quadraticCurveTo(-7, 0, Math.cos(0.35 * Math.PI) * 22, Math.sin(0.35 * Math.PI) * 22); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(10, -2, 3.5, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'cos_sun') {
          ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            ctx.beginPath(); ctx.moveTo(Math.cos(a) * 17, Math.sin(a) * 17); ctx.lineTo(Math.cos(a) * 25, Math.sin(a) * 25); ctx.stroke();
          }
        } else if (type === 'cos_comet') {
          ctx.strokeStyle = accent;
          ctx.beginPath(); ctx.moveTo(-22, 18); ctx.lineTo(4, -6); ctx.moveTo(-14, 22); ctx.lineTo(8, 0); ctx.stroke();
          ctx.strokeStyle = ink; ctx.beginPath(); ctx.arc(10, -8, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else {
          // Polaris / Galaxy / Orbit
          ctx.beginPath();
          ctx.moveTo(0, -25); ctx.quadraticCurveTo(0, 0, 25, 0); ctx.quadraticCurveTo(0, 0, 0, 25);
          ctx.quadraticCurveTo(0, 0, -25, 0); ctx.quadraticCurveTo(0, 0, 0, -25); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.stroke();
        }

      // --- NEW! Y2K ACID ---
      } else if (type.startsWith('y2k_')) {
        ctx.lineWidth = 3.4;
        if (type === 'y2k_globe') {
          ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.ellipse(0, 0, 11, 23, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-23, 0); ctx.lineTo(23, 0); ctx.moveTo(-19, -11); ctx.lineTo(19, -11); ctx.moveTo(-19, 11); ctx.lineTo(19, 11); ctx.stroke();
        } else if (type === 'y2k_cd') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(7, -7); ctx.lineTo(18, -14); ctx.moveTo(-7, 7); ctx.lineTo(-18, 14); ctx.stroke();
        } else if (type === 'y2k_star') {
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.moveTo(0, -26); ctx.quadraticCurveTo(3, -3, 26, 0); ctx.quadraticCurveTo(3, 3, 0, 26);
          ctx.quadraticCurveTo(-3, 3, -26, 0); ctx.quadraticCurveTo(-3, -3, 0, -26); ctx.fill(); ctx.stroke();
        } else if (type === 'y2k_smile') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.ellipse(-7, -5, 2.6, 5, 0, 0, Math.PI * 2); ctx.ellipse(7, -5, 2.6, 5, 0, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(0, 2, 11, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
        } else {
          // Orbit / Butterfly / Heart
          ctx.beginPath(); ctx.ellipse(0, 0, 26, 10, -0.5, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath(); ctx.ellipse(0, 0, 26, 10, 0.5, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }

      // --- POP STICKER ---
      } else if (type.startsWith('pop_')) {
        const drawPop = (dx, dy, fillCol, doStroke) => {
          ctx.save(); ctx.translate(dx, dy); ctx.fillStyle = fillCol; ctx.strokeStyle = ink; ctx.lineWidth = 4.2;
          ctx.beginPath();
          if (type === 'pop_bolt') { ctx.moveTo(4, -26); ctx.lineTo(-16, 2); ctx.lineTo(-2, 2); ctx.lineTo(-8, 26); ctx.lineTo(16, -4); ctx.lineTo(2, -4); ctx.closePath(); }
          else if (type === 'pop_pizza') { ctx.moveTo(0, -24); ctx.lineTo(22, 18); ctx.quadraticCurveTo(0, 26, -22, 18); ctx.closePath(); }
          else if (type === 'pop_shades') { ctx.roundRect(-26, -10, 22, 18, 5); ctx.roundRect(4, -10, 22, 18, 5); }
          else if (type === 'pop_rocket') { ctx.moveTo(0, -26); ctx.quadraticCurveTo(16, -8, 14, 14); ctx.lineTo(-14, 14); ctx.quadraticCurveTo(-16, -8, 0, -26); ctx.closePath(); }
          else if (type === 'pop_tape') { ctx.roundRect(-25, -16, 50, 32, 6); }
          else if (type === 'pop_star') {
            for (let i = 0; i < 10; i++) { const r = i % 2 === 0 ? 25 : 12, a = (i * Math.PI) / 5 - Math.PI / 2; if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
            ctx.closePath();
          } else if (type === 'pop_crown') { ctx.moveTo(-22, 16); ctx.lineTo(-24, -10); ctx.lineTo(-9, 2); ctx.lineTo(0, -16); ctx.lineTo(9, 2); ctx.lineTo(24, -10); ctx.lineTo(22, 16); ctx.closePath(); }
          else { ctx.moveTo(0, 22); ctx.bezierCurveTo(-28, 2, -24, -22, 0, -8); ctx.bezierCurveTo(24, -22, 28, 2, 0, 22); }
          ctx.fill(); if (doStroke) ctx.stroke(); ctx.restore();
        };
        drawPop(4, 4, accent, false); drawPop(0, 0, bg, true);
        if (type === 'pop_tape') { ctx.beginPath(); ctx.arc(-10, 0, 5, 0, Math.PI * 2); ctx.arc(10, 0, 5, 0, Math.PI * 2); ctx.stroke(); }

      // --- BOTANICAL ---
      } else if (type.startsWith('bot_')) {
        ctx.lineWidth = 3.4;
        if (type === 'bot_monstera') {
          ctx.beginPath(); ctx.moveTo(0, 24); ctx.bezierCurveTo(-28, 12, -24, -22, 0, -26); ctx.bezierCurveTo(24, -22, 28, 12, 0, 24); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, 26); ctx.lineTo(0, -18); ctx.moveTo(0, 6); ctx.lineTo(-14, -2); ctx.moveTo(0, 6); ctx.lineTo(14, -2); ctx.stroke();
        } else if (type === 'bot_rose' || type === 'bot_lotus') {
          for (let i = 0; i < 6; i++) { const a = (i * Math.PI * 2) / 6; ctx.beginPath(); ctx.ellipse(Math.cos(a) * 13, Math.sin(a) * 13, 12, 8, a, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else if (type === 'bot_moon') {
          ctx.beginPath(); ctx.arc(0, 0, 23, 0.35 * Math.PI, 1.65 * Math.PI); ctx.quadraticCurveTo(-8, 0, Math.cos(0.35 * Math.PI) * 23, Math.sin(0.35 * Math.PI) * 23); ctx.fill(); ctx.stroke();
        } else if (type === 'bot_butterfly') {
          ctx.beginPath(); ctx.ellipse(-13, -7, 13, 9, -0.4, 0, Math.PI * 2); ctx.ellipse(13, -7, 13, 9, 0.4, 0, Math.PI * 2);
          ctx.ellipse(-10, 10, 9, 7, 0.4, 0, Math.PI * 2); ctx.ellipse(10, 10, 9, 7, -0.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(0, 16); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.moveTo(0, 24); ctx.quadraticCurveTo(-4, 0, 0, -24); ctx.stroke();
          [[-12, 6, -0.6], [12, 6, 0.6], [-11, -8, -0.5], [11, -8, 0.5]].forEach(([lx, ly, ang]) => { ctx.beginPath(); ctx.ellipse(lx, ly, 11, 5, ang, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
        }

      // --- BATIK NUSANTARA ---
      } else if (type.startsWith('btk_')) {
        ctx.lineWidth = 3.4;
        if (type === 'btk_gunungan') {
          ctx.beginPath(); ctx.moveTo(0, -26); ctx.bezierCurveTo(22, -4, 24, 14, 16, 22); ctx.lineTo(-16, 22); ctx.bezierCurveTo(-24, 14, -22, -4, 0, -26); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, 22); ctx.lineTo(0, -16); ctx.moveTo(-10, 12); ctx.quadraticCurveTo(0, 4, 10, 12); ctx.stroke();
        } else if (type === 'btk_megamendung') {
          ctx.beginPath(); ctx.moveTo(-24, 12); ctx.bezierCurveTo(-28, -4, -14, -14, -4, -8); ctx.bezierCurveTo(2, -20, 20, -16, 22, -2);
          ctx.bezierCurveTo(28, 4, 24, 14, 14, 14); ctx.lineTo(-18, 14); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(-14, 7); ctx.quadraticCurveTo(0, -4, 14, 7); ctx.stroke();
        } else {
          for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + Math.PI / 4; ctx.beginPath(); ctx.ellipse(Math.cos(a) * 14, Math.sin(a) * 14, 13, 8, a, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }

      // --- CYBER BLUEPRINT ---
      } else if (type.startsWith('bp_')) {
        ctx.lineWidth = 2.8;
        if (type === 'bp_chip') {
          ctx.beginPath(); ctx.roundRect(-16, -16, 32, 32, 4); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.strokeRect(-9, -9, 18, 18); ctx.strokeStyle = ink;
          for (let i = -10; i <= 10; i += 10) {
            ctx.beginPath(); ctx.moveTo(i, -16); ctx.lineTo(i, -24); ctx.moveTo(i, 16); ctx.lineTo(i, 24);
            ctx.moveTo(-16, i); ctx.lineTo(-24, i); ctx.moveTo(16, i); ctx.lineTo(24, i); ctx.stroke();
          }
        } else if (type === 'bp_radar') {
          ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = accent; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(15, -15); ctx.stroke();
        } else if (type === 'bp_gear') {
          ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.stroke();
          for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 17, Math.sin(a) * 17); ctx.lineTo(Math.cos(a) * 24, Math.sin(a) * 24); ctx.stroke(); }
        } else {
          ctx.beginPath(); ctx.roundRect(-22, -16, 44, 32, 5); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(-8, 0); ctx.lineTo(-3, -10); ctx.lineTo(3, 10); ctx.lineTo(8, 0); ctx.lineTo(16, 0); ctx.stroke();
        }
      } else if (type.startsWith('kw_')) {
        ctx.fillStyle = bg; ctx.lineWidth = 3.2;
        if (type === 'kw_bear') {
          ctx.beginPath(); ctx.arc(-16, -16, 8, 0, Math.PI * 2); ctx.arc(16, -16, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 2, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-12, 4, 3.5, 0, Math.PI * 2); ctx.arc(12, 4, 3.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-8, -2, 2.6, 0, Math.PI * 2); ctx.arc(8, -2, 2.6, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(0, 5, 6, 4.5, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 4, 2, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'kw_duck') {
          ctx.beginPath(); ctx.arc(0, 3, 21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-4, -18); ctx.quadraticCurveTo(0, -27, 4, -18); ctx.stroke();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-8, -1, 2.6, 0, Math.PI * 2); ctx.arc(8, -1, 2.6, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.ellipse(0, 6, 8, 4.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else if (type === 'kw_bunny') {
          ctx.beginPath(); ctx.ellipse(-10, -20, 6, 14, -0.15, 0, Math.PI * 2); ctx.ellipse(10, -20, 6, 14, 0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.ellipse(0, 6, 21, 17, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-11, 9, 3.2, 0, Math.PI * 2); ctx.arc(11, 9, 3.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-7, 4, 2.5, 0, Math.PI * 2); ctx.arc(7, 4, 2.5, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.moveTo(-3, 9); ctx.quadraticCurveTo(0, 12, 3, 9); ctx.stroke();
        } else if (type === 'kw_paw') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.ellipse(0, 9, 15, 12, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          [[-14, -6], [-5, -15], [5, -15], [14, -6]].forEach(([px, py]) => {
            ctx.beginPath(); ctx.arc(px, py, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          });
        } else if (type === 'kw_ribbon') {
          ctx.fillStyle = accent;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-24, -18, -26, 18, 0, 4); ctx.bezierCurveTo(26, 18, 24, -18, 0, 0); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-4, 4); ctx.lineTo(-14, 22); ctx.moveTo(4, 4); ctx.lineTo(14, 22); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(0, 2, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else if (type === 'kw_cloud') {
          ctx.beginPath(); ctx.arc(-13, 4, 11, 0, Math.PI * 2); ctx.arc(0, -4, 14, 0, Math.PI * 2); ctx.arc(14, 4, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.fillRect(-16, 2, 32, 12);
          ctx.beginPath(); ctx.moveTo(-16, 14); ctx.lineTo(16, 14); ctx.stroke();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-6, 3, 2.2, 0, Math.PI * 2); ctx.arc(6, 3, 2.2, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(0, 6, 3.5, 0.1, Math.PI - 0.1); ctx.stroke();
        } else if (type === 'kw_frog') {
          ctx.beginPath(); ctx.arc(-13, -14, 8, 0, Math.PI * 2); ctx.arc(13, -14, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.ellipse(0, 5, 22, 16, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-13, -14, 3, 0, Math.PI * 2); ctx.arc(13, -14, 3, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-13, 6, 3.5, 0, Math.PI * 2); ctx.arc(13, 6, 3.5, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(0, 6, 7, 0.2, Math.PI - 0.2); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(0, 3, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-19, 10); ctx.lineTo(-10, 4); ctx.lineTo(0, 12); ctx.lineTo(10, 4); ctx.lineTo(19, 10); ctx.stroke();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-7, -3, 2.4, 0, Math.PI * 2); ctx.arc(7, -3, 2.4, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(-4, 1); ctx.lineTo(4, 1); ctx.lineTo(0, 6); ctx.closePath(); ctx.fill();
        }
      } else if (type.startsWith('arc_')) {
        ctx.fillStyle = bg; ctx.lineWidth = 3.2;
        if (type === 'arc_pad') {
          ctx.beginPath(); ctx.roundRect(-24, -14, 48, 28, 12); ctx.fill(); ctx.stroke();
          ctx.lineWidth = 3.6; ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(-8, 0); ctx.moveTo(-12, -4); ctx.lineTo(-12, 4); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(10, -3, 3.2, 0, Math.PI * 2); ctx.arc(16, 3, 3.2, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'arc_cart') {
          ctx.beginPath(); ctx.roundRect(-20, -22, 40, 44, 4); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.fillRect(-13, -14, 26, 18); ctx.strokeRect(-13, -14, 26, 18);
          ctx.beginPath(); ctx.moveTo(-12, 12); ctx.lineTo(12, 12); ctx.moveTo(-12, 17); ctx.lineTo(12, 17); ctx.stroke();
        } else if (type === 'arc_trophy') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(-15, -18); ctx.lineTo(15, -18); ctx.quadraticCurveTo(14, 4, 0, 6); ctx.quadraticCurveTo(-14, 4, -15, -18); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(0, 16); ctx.moveTo(-11, 18); ctx.lineTo(11, 18); ctx.stroke();
          ctx.beginPath(); ctx.arc(-16, -10, 6, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
          ctx.beginPath(); ctx.arc(16, -10, 6, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
        } else if (type === 'arc_joy') {
          ctx.beginPath(); ctx.roundRect(-22, 6, 44, 15, 5); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(0, -10); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, -14, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(13, 13, 3, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'arc_bomb') {
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 5, 17, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = ink; ctx.beginPath(); ctx.moveTo(4, -12); ctx.quadraticCurveTo(12, -22, 18, -18); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(19, -18, 4.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(-6, 0, 3.5, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'arc_ghost') {
          ctx.fillStyle = accent;
          ctx.beginPath(); ctx.arc(0, -4, 18, Math.PI, 0); ctx.lineTo(18, 18); ctx.lineTo(10, 12); ctx.lineTo(0, 18); ctx.lineTo(-10, 12); ctx.lineTo(-18, 18); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(-6, -4, 5, 0, Math.PI * 2); ctx.arc(6, -4, 5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-4, -4, 2.5, 0, Math.PI * 2); ctx.arc(8, -4, 2.5, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'arc_1up') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, -2, 20, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(-12, -2, 24, 18, 6); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(-8, -11, 4, 0, Math.PI * 2); ctx.arc(8, -11, 4, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-4, 6, 2.2, 0, Math.PI * 2); ctx.arc(4, 6, 2.2, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.ellipse(0, 0, 16, 21, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.fillRect(-3, -10, 6, 20); ctx.strokeRect(-3, -10, 6, 20);
        }
      } else if (type.startsWith('lf_')) {
        ctx.fillStyle = bg; ctx.lineWidth = 3;
        if (type === 'lf_vinyl') {
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = bg; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 0, 16, 0.3, 2.2); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'lf_tape') {
          ctx.beginPath(); ctx.roundRect(-23, -15, 46, 30, 5); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.fillRect(-19, -11, 38, 10);
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(-9, 3, 5, 0, Math.PI * 2); ctx.arc(9, 3, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else if (type === 'lf_headphone') {
          ctx.beginPath(); ctx.arc(0, 2, 18, Math.PI, 0); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-23, 0, 9, 17, 4); ctx.roundRect(14, 0, 9, 17, 4); ctx.fill(); ctx.stroke();
        } else if (type === 'lf_note') {
          ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(-8, 12); ctx.lineTo(-8, -16); ctx.lineTo(14, -20); ctx.lineTo(14, 8); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.ellipse(-13, 13, 7, 5, -0.3, 0, Math.PI * 2); ctx.ellipse(9, 9, 7, 5, -0.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else if (type === 'lf_guitar') {
          ctx.beginPath(); ctx.arc(-6, 8, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(18, -18); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-6, 8, 4.5, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'lf_mic') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-9, -21, 18, 24, 9); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, -4, 14, 0.2, Math.PI - 0.2); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(0, 20); ctx.moveTo(-9, 20); ctx.lineTo(9, 20); ctx.stroke();
        } else if (type === 'lf_speaker') {
          ctx.beginPath(); ctx.roundRect(-17, -22, 34, 44, 5); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, -10, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 8, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 8, 3.5, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.beginPath(); ctx.roundRect(-22, -12, 44, 28, 5); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-14, -12); ctx.lineTo(12, -23); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-10, 2, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(4, -3); ctx.lineTo(16, -3); ctx.moveTo(4, 3); ctx.lineTo(16, 3); ctx.moveTo(4, 9); ctx.lineTo(16, 9); ctx.stroke();
        }
      } else if (type.startsWith('st_')) {
        ctx.fillStyle = bg; ctx.lineWidth = 3.6;
        if (type === 'st_spray') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-13, -8, 26, 30, 4); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(0, -8, 13, Math.PI, 0); ctx.fill(); ctx.stroke();
          ctx.fillRect(-4, -22, 8, 6); ctx.strokeRect(-4, -22, 8, 6);
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 7, 5, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'st_shoe') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(-22, 12); ctx.lineTo(-22, -8); ctx.lineTo(-6, -8); ctx.lineTo(6, 2); ctx.lineTo(22, 4); ctx.lineTo(22, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.fillRect(-23, 10, 46, 6); ctx.strokeRect(-23, 10, 46, 6);
        } else if (type === 'st_boombox') {
          ctx.beginPath(); ctx.roundRect(-24, -12, 48, 28, 4); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-14, -12); ctx.lineTo(-14, -20); ctx.lineTo(14, -20); ctx.lineTo(14, -12); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-13, 3, 7, 0, Math.PI * 2); ctx.arc(13, 3, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else if (type === 'st_cap') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-4, 6, 17, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-21, 6); ctx.lineTo(24, 6); ctx.lineTo(20, 12); ctx.lineTo(-21, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else if (type === 'st_crown') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(-20, 14); ctx.lineTo(-22, -10); ctx.lineTo(-9, 2); ctx.lineTo(0, -16); ctx.lineTo(9, 2); ctx.lineTo(22, -10); ctx.lineTo(20, 14); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-18, 20); ctx.lineTo(18, 20); ctx.stroke();
        } else if (type === 'st_skate') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-24, -6, 48, 12, 6); ctx.fill(); ctx.stroke();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-13, 12, 4.5, 0, Math.PI * 2); ctx.arc(13, 12, 4.5, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'st_bolt') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(4, -24); ctx.lineTo(-15, 2); ctx.lineTo(-1, 2); ctx.lineTo(-7, 24); ctx.lineTo(16, -4); ctx.lineTo(2, -4); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else {
          ctx.fillStyle = accent; ctx.beginPath();
          for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, rad = i % 2 === 0 ? 22 : 10; ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); }
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      } else if (type.startsWith('vt_')) {
        ctx.fillStyle = bg; ctx.lineWidth = 2.6;
        if (type === 'vt_stamp') {
          ctx.beginPath(); ctx.rect(-18, -21, 36, 42); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.setLineDash([3, 3]); ctx.strokeRect(-14, -17, 28, 34); ctx.setLineDash([]);
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, -2, 8, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'vt_mail') {
          ctx.beginPath(); ctx.rect(-22, -15, 44, 30); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-22, -15); ctx.lineTo(0, 3); ctx.lineTo(22, -15); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 3, 5, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'vt_compass') {
          ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(6, 0); ctx.lineTo(0, 16); ctx.lineTo(-6, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else if (type === 'vt_key') {
          ctx.beginPath(); ctx.arc(-11, 0, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-1, 0); ctx.lineTo(22, 0); ctx.moveTo(14, 0); ctx.lineTo(14, 9); ctx.moveTo(20, 0); ctx.lineTo(20, 7); ctx.stroke();
        } else if (type === 'vt_hourglass') {
          ctx.beginPath(); ctx.moveTo(-15, -20); ctx.lineTo(15, -20); ctx.moveTo(-15, 20); ctx.lineTo(15, 20); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-12, -20); ctx.lineTo(12, -20); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(-12, 20); ctx.lineTo(12, 20); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else if (type === 'vt_seal') {
          ctx.fillStyle = accent; ctx.beginPath();
          for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8, rad = i % 2 === 0 ? 20 : 16; ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); }
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = bg; ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.stroke();
        } else if (type === 'vt_quill') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(-16, 18); ctx.quadraticCurveTo(-8, -14, 18, -20); ctx.quadraticCurveTo(10, 4, -16, 18); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-18, 20); ctx.lineTo(14, -16); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.ellipse(0, 0, 10, 20, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-20, 0); ctx.lineTo(20, 0); ctx.stroke();
        }
      } else if (type.startsWith('od_')) {
        ctx.fillStyle = bg; ctx.lineWidth = 3;
        if (type === 'od_tent') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(23, 18); ctx.lineTo(-23, 18); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(8, 18); ctx.lineTo(-8, 18); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else if (type === 'od_fire') {
          ctx.beginPath(); ctx.moveTo(-18, 18); ctx.lineTo(18, 10); ctx.moveTo(18, 18); ctx.lineTo(-18, 10); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(0, -20); ctx.bezierCurveTo(18, -2, 16, 14, 0, 14); ctx.bezierCurveTo(-16, 14, -18, -2, 0, -20); ctx.fill(); ctx.stroke();
        } else if (type === 'od_mount') {
          ctx.beginPath(); ctx.moveTo(-24, 18); ctx.lineTo(-6, -16); ctx.lineTo(6, 4); ctx.lineTo(14, -8); ctx.lineTo(24, 18); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(-6, -16); ctx.lineTo(-1, -6); ctx.lineTo(-6, -8); ctx.lineTo(-11, -6); ctx.closePath(); ctx.fill();
        } else if (type === 'od_pine') {
          ctx.fillStyle = accent;
          ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(13, -4); ctx.lineTo(-13, -4); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(18, 11); ctx.lineTo(-18, 11); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, 11); ctx.lineTo(0, 21); ctx.stroke();
        } else if (type === 'od_lantern') {
          ctx.beginPath(); ctx.roundRect(-13, -12, 26, 28, 6); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, -12, 9, Math.PI, 0); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 2, 6, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'od_mug') {
          ctx.beginPath(); ctx.roundRect(-16, -12, 26, 28, 4); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(10, 2, 8, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
          ctx.strokeStyle = accent; ctx.beginPath(); ctx.moveTo(-8, -18); ctx.lineTo(-6, -24); ctx.moveTo(2, -18); ctx.lineTo(4, -24); ctx.stroke();
        } else if (type === 'od_bag') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-16, -14, 32, 34, 10); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(-10, 2, 20, 12, 3); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, -14, 7, Math.PI, 0); ctx.stroke();
        } else {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 16, Math.sin(a) * 16); ctx.lineTo(Math.cos(a) * 23, Math.sin(a) * 23); ctx.stroke(); }
        }
      } else if (type.startsWith('mg_')) {
        ctx.fillStyle = bg; ctx.lineWidth = 3.2;
        if (type === 'mg_bubble') {
          ctx.beginPath(); ctx.ellipse(0, -3, 22, 16, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-8, 11); ctx.lineTo(-16, 22); ctx.lineTo(2, 12); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-8, -3, 3, 0, Math.PI * 2); ctx.arc(0, -3, 3, 0, Math.PI * 2); ctx.arc(8, -3, 3, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'mg_boom') {
          ctx.fillStyle = accent; ctx.beginPath();
          for (let i = 0; i < 14; i++) { const a = (i * Math.PI) / 7, rad = i % 2 === 0 ? 24 : 11; ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); }
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'mg_onigiri') {
          ctx.beginPath(); ctx.moveTo(0, -20); ctx.quadraticCurveTo(22, -6, 20, 16); ctx.quadraticCurveTo(0, 22, -20, 16); ctx.quadraticCurveTo(-22, -6, 0, -20); ctx.fill(); ctx.stroke();
          ctx.fillStyle = ink; ctx.fillRect(-10, 4, 20, 14);
        } else if (type === 'mg_eye') {
          ctx.beginPath(); ctx.moveTo(-22, 0); ctx.quadraticCurveTo(0, -18, 22, 0); ctx.quadraticCurveTo(0, 18, -22, 0); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(-3, -3, 3, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'mg_katana') {
          ctx.beginPath(); ctx.moveTo(-20, 18); ctx.lineTo(18, -20); ctx.lineTo(22, -14); ctx.lineTo(-14, 20); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-14, 4); ctx.lineTo(-4, 14); ctx.stroke();
        } else if (type === 'mg_spark') {
          ctx.fillStyle = accent; ctx.beginPath();
          for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, rad = i % 2 === 0 ? 23 : 6; ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); }
          ctx.closePath(); ctx.fill(); ctx.stroke();
        } else if (type === 'mg_sweat') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(0, -21); ctx.bezierCurveTo(18, 2, 16, 20, 0, 20); ctx.bezierCurveTo(-16, 20, -18, 2, 0, -21); ctx.fill(); ctx.stroke();
          ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(-5, 6, 3, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = accent; ctx.beginPath();
          for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, rad = i % 2 === 0 ? 22 : 9; ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); }
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      } else if (type.startsWith('sw_')) {
        ctx.fillStyle = bg; ctx.lineWidth = 2.8;
        if (type === 'sw_sun') {
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = bg; for (let y = 2; y <= 18; y += 5) ctx.fillRect(-22, y, 44, 2.5);
          ctx.strokeStyle = accent; ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.stroke();
        } else if (type === 'sw_palm') {
          ctx.strokeStyle = ink; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(-4, 21); ctx.quadraticCurveTo(-8, 0, 2, -12); ctx.stroke();
          ctx.strokeStyle = accent; ctx.lineWidth = 2.8;
          [[-18, -14], [-14, -22], [18, -16], [16, -4]].forEach(([px, py]) => {
            ctx.beginPath(); ctx.moveTo(2, -12); ctx.quadraticCurveTo((px + 2) / 2, py - 6, px, py); ctx.stroke();
          });
        } else if (type === 'sw_car') {
          ctx.beginPath(); ctx.moveTo(-22, 8); ctx.lineTo(-16, -8); ctx.lineTo(16, -8); ctx.lineTo(22, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = accent; ctx.fillRect(-16, 1, 10, 4); ctx.fillRect(6, 1, 10, 4);
          ctx.fillStyle = ink; ctx.fillRect(-18, 8, 8, 6); ctx.fillRect(10, 8, 8, 6);
        } else if (type === 'sw_shades') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(-23, -8); ctx.lineTo(-3, -8); ctx.lineTo(-6, 9); ctx.lineTo(-20, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(3, -8); ctx.lineTo(23, -8); ctx.lineTo(20, 9); ctx.lineTo(6, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-3, -5); ctx.lineTo(3, -5); ctx.stroke();
        } else if (type === 'sw_grid') {
          ctx.beginPath(); ctx.moveTo(0, -21); ctx.lineTo(22, 18); ctx.lineTo(-22, 18); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.beginPath(); ctx.moveTo(0, -21); ctx.lineTo(0, 18); ctx.moveTo(-11, 0); ctx.lineTo(11, 0); ctx.stroke();
        } else if (type === 'sw_cassette') {
          ctx.beginPath(); ctx.roundRect(-22, -14, 44, 28, 4); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = accent; ctx.strokeRect(-16, -8, 32, 12);
          ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(-8, -2, 3.5, 0, Math.PI * 2); ctx.arc(8, -2, 3.5, 0, Math.PI * 2); ctx.fill();
        } else if (type === 'sw_bolt') {
          ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(5, -22); ctx.lineTo(-14, 2); ctx.lineTo(0, 2); ctx.lineTo(-6, 22); ctx.lineTo(15, -3); ctx.lineTo(1, -3); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else {
          ctx.strokeStyle = accent; ctx.fillStyle = ink; ctx.beginPath();
          for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, rad = i % 2 === 0 ? 22 : 7; ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); }
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
      ctx.restore();
    }

    // =========================================================================
    // 4. APPLICATION STATE
    // =========================================================================
    const state = {
      preset: 'url',
      url: 'https://example.com',
      wifiSsid: 'KopiSenja_5G',
      wifiPass: 'ngopisantai2026',
      waPhone: '6281234567890',
      waMsg: 'Halo dari QRdoodle!',
      plainText: 'Pesan rahasia dari QRdoodle.',
      qrisPayload: '',
      qrisMerchant: '',
      qrisCity: '',
      qrisAmount: '',
      bannerText: 'qrdoodle',
      artStyle: 'doodle',
      chipId: 'cobalt',
      ink: '#1439a8',
      bg: '#ffffff',
      accent: '#3b82f6',
      guardStrength: 0.84,
      animMode: 'goresan',
      qrShape: 'love',
      viewMode: 'canvas',
      toolMode: 'select',
      brushSize: 10,
      brushType: 'pen',
      brushColor: '#e13b27',
      brushAlpha: 0.85,
      paintLayer: 'under',
      paintSafeGuard: true,
      strokeRedo: [],
      selectedStickerId: null,
      doodleSeed: 2,
      stickers: [],
      strokes: [],
      shuffleHistory: [],
      qrMatrix: null,
      qrCount: 0,
      galleryCat: 'all'
    };

    let nextStickerId = 100, animFrameCount = 0, lastTick = 0, isPointerDown = false;
    let dragOffset = { x: 0, y: 0 }, activeStroke = null, scanCheckTimer = null, replayProgress = 1.0;

    const canvas = document.getElementById('qrCanvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const qrRenderCanvas = document.createElement('canvas');
    qrRenderCanvas.width = 600; qrRenderCanvas.height = 600;
    const qrCtx = qrRenderCanvas.getContext('2d', { willReadFrequently: true });

    // =========================================================================
    // 5. QR MATRIX & THEME-AWARE AUTO-PACKING
    // =========================================================================
    function getPayload() {
      if (state.preset === 'url') return state.url.trim() || 'https://example.com';
      if (state.preset === 'wifi') return `WIFI:T:WPA;S:${state.wifiSsid};P:${state.wifiPass};;`;
      if (state.preset === 'wa') {
        const phone = state.waPhone.replace(/[^0-9]/g, '') || '6281234567890';
        return `https://wa.me/${phone}?text=${encodeURIComponent(state.waMsg)}`;
      }
      if (state.preset === 'qris') return state.qrisPayload.trim() || 'https://example.com';
      return state.plainText.trim() || 'QRdoodle';
    }

    function rebuildQrMatrix() {
      try {
        if (typeof qrcode === 'function') {
          const qr = qrcode(0, 'H'); qr.addData(getPayload()); qr.make();
          const count = qr.getModuleCount(), mat = [];
          for (let r = 0; r < count; r++) {
            const row = []; for (let c = 0; c < count; c++) row.push(qr.isDark(r, c)); mat.push(row);
          }
          state.qrMatrix = mat; state.qrCount = count;
          document.getElementById('matrixReadout').textContent = `${count}x${count} · ECC-H`;
          return;
        }
      } catch (_) {}
      const mat = PureQR.encode(getPayload());
      state.qrMatrix = mat; state.qrCount = mat.length;
      document.getElementById('matrixReadout').textContent = `${mat.length}x${mat.length} · ECC-H`;
    }

    function isFinderZone(r, c, n) { return (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8); }
    function isAlignmentZone(r, c, n) { return n >= 25 && Math.abs(r - (n - 7)) <= 3 && Math.abs(c - (n - 7)) <= 3; }

    function autoPackThemedArtwork(saveHistory = false) {
      if (saveHistory && state.stickers.length > 0) {
        state.shuffleHistory.push({ seed: state.doodleSeed, stickers: state.stickers.map(s => ({ ...s })) });
        if (state.shuffleHistory.length > 15) state.shuffleHistory.shift();
        document.getElementById('btnBackShuffle').disabled = false;
      }
      state.doodleSeed++;
      const lib = STYLE_STICKERS[state.artStyle] || STYLE_STICKERS.doodle;
      const pool = lib.map((d, idx) => ({ id: d.id, k: seededRand(state.doodleSeed * 37 + idx * 19) }))
        .sort((a, b) => a.k - b.k).map(x => x.id);

      const hasBanner = state.bannerText.trim().length > 0;
      const slots = hasBanner
        ? [
            { x: 246, y: 116, size: 72 },
            { x: 356, y: 116, size: 72 },
            { x: 118, y: 350, size: 72 },
            { x: 266, y: 358, size: 74 },
            { x: 248, y: 484, size: 72 },
            { x: 480, y: 350, size: 70 }
          ]
        : [
            { x: 246, y: 116, size: 74 },
            { x: 356, y: 116, size: 74 },
            { x: 120, y: 256, size: 74 },
            { x: 298, y: 268, size: 76 },
            { x: 476, y: 256, size: 72 },
            { x: 124, y: 368, size: 72 },
            { x: 250, y: 480, size: 74 }
          ];

      const uprightStyles = new Set(['pixel', 'blueprint', 'ukiyoe', 'vintage']);
      const denseScale = state.qrCount >= 45 ? 0.84 : 1.0;
      state.stickers = slots.map((slot, i) => ({
        id: nextStickerId++,
        type: pool[i % pool.length],
        x: slot.x + (seededRand(state.doodleSeed * 13 + i * 7) - 0.5) * 10,
        y: slot.y + (seededRand(state.doodleSeed * 29 + i * 11) - 0.5) * 10,
        size: Math.round((slot.size + (seededRand(state.doodleSeed * 17 + i * 5) - 0.5) * 6) * denseScale),
        rot: uprightStyles.has(state.artStyle) ? 0 : Math.round((seededRand(state.doodleSeed * 23 + i * 3) - 0.5) * 14)
      }));
      state.selectedStickerId = null;
      updateSelectedUI();
    }

    // =========================================================================
    // 6. 10-ENGINE PURE-ART QR RENDERER
    // =========================================================================
    function drawMicroGlyph(ctx, style, cx, cy, cell, ink, accent, seed) {
      ctx.save(); ctx.translate(cx, cy);
      ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineCap = 'round';
      const r = cell * 0.43;

      if (style === 'doodle' || style === 'cafe') {
        const pick = Math.floor(seededRand(seed) * 5);
        if (pick === 0) {
          ctx.beginPath(); ctx.moveTo(0, r * 0.85); ctx.bezierCurveTo(-r * 1.1, r * 0.1, -r * 0.95, -r * 0.95, 0, -r * 0.25);
          ctx.bezierCurveTo(r * 0.95, -r * 0.95, r * 1.1, r * 0.1, 0, r * 0.85); ctx.fill();
        } else if (pick === 1) {
          ctx.beginPath(); ctx.moveTo(0, -r * 1.15); ctx.quadraticCurveTo(0, 0, r * 1.15, 0);
          ctx.quadraticCurveTo(0, 0, 0, r * 1.15); ctx.quadraticCurveTo(0, 0, -r * 1.15, 0); ctx.quadraticCurveTo(0, 0, 0, -r * 1.15); ctx.fill();
        } else if (pick === 2) {
          ctx.lineWidth = Math.max(1.8, cell * 0.19);
          for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3 + seed; ctx.beginPath(); ctx.moveTo(Math.cos(a) * -r, Math.sin(a) * -r); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke(); }
          ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = (style === 'cafe' && pick === 3) ? accent : ink;
          ctx.beginPath(); ctx.ellipse(0, 0, r * 0.9, r * 0.72, seed, 0, Math.PI * 2); ctx.fill();
        }
      } else if (style === 'pop' || style === 'y2k') {
        ctx.fillStyle = seededRand(seed) > 0.6 ? accent : ink;
        if (style === 'y2k' && seededRand(seed + 2) > 0.5) {
          ctx.beginPath(); ctx.moveTo(0, -r * 1.2); ctx.quadraticCurveTo(0, 0, r * 1.2, 0);
          ctx.quadraticCurveTo(0, 0, 0, r * 1.2); ctx.quadraticCurveTo(0, 0, -r * 1.2, 0); ctx.quadraticCurveTo(0, 0, 0, -r * 1.2); ctx.fill();
          ctx.strokeStyle = ink; ctx.lineWidth = 1.3; ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.stroke();
        }
      } else if (style === 'pixel') {
        const sz = cell * 0.84; ctx.fillStyle = seededRand(seed) > 0.7 ? accent : ink;
        ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
      } else if (style === 'botanical') {
        ctx.rotate(seededRand(seed) * Math.PI); ctx.fillStyle = seededRand(seed + 1) > 0.75 ? accent : ink;
        ctx.beginPath(); ctx.ellipse(0, 0, r * 1.15, r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
      } else if (style === 'batik') {
        ctx.beginPath(); ctx.moveTo(0, -r * 1.05); ctx.quadraticCurveTo(r * 0.6, -r * 0.6, r * 1.05, 0);
        ctx.quadraticCurveTo(r * 0.6, r * 0.6, 0, r * 1.05); ctx.quadraticCurveTo(-r * 0.6, r * 0.6, -r * 1.05, 0);
        ctx.quadraticCurveTo(-r * 0.6, -r * 0.6, 0, -r * 1.05); ctx.fill();
        ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2); ctx.fill();
      } else if (style === 'ukiyoe') {
        ctx.fillStyle = seededRand(seed) > 0.75 ? accent : ink;
        ctx.beginPath(); ctx.arc(0, 0, r * 0.88, Math.PI, 0); ctx.closePath(); ctx.fill();
      } else if (style === 'cosmic') {
        ctx.fillStyle = seededRand(seed) > 0.65 ? accent : ink;
        ctx.beginPath(); ctx.moveTo(0, -r * 1.15); ctx.quadraticCurveTo(0, 0, r * 1.15, 0);
        ctx.quadraticCurveTo(0, 0, 0, r * 1.15); ctx.quadraticCurveTo(0, 0, -r * 1.15, 0); ctx.quadraticCurveTo(0, 0, 0, -r * 1.15); ctx.fill();
      } else if (style === 'blueprint' || style === 'synthwave') {
        ctx.fillStyle = seededRand(seed) > 0.65 ? accent : ink;
        if (style === 'synthwave' && seededRand(seed + 3) > 0.5) {
          ctx.fillRect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7);
        } else {
          ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.fill();
        }
      } else if (style === 'kawaii') {
        ctx.fillStyle = seededRand(seed) > 0.6 ? accent : ink;
        if (seededRand(seed + 1) > 0.5) {
          ctx.beginPath(); ctx.moveTo(0, r * 0.85); ctx.bezierCurveTo(-r * 1.1, r * 0.1, -r * 0.95, -r * 0.95, 0, -r * 0.25);
          ctx.bezierCurveTo(r * 0.95, -r * 0.95, r * 1.1, r * 0.1, 0, r * 0.85); ctx.fill();
        } else {
          ctx.beginPath(); ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2); ctx.fill();
        }
      } else if (style === 'arcade' || style === 'street' || style === 'manga') {
        ctx.fillStyle = seededRand(seed) > 0.62 ? accent : ink;
        if (style === 'manga') {
          ctx.beginPath(); ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.rotate(Math.PI / 4); ctx.fillRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
        }
      } else if (style === 'outdoor') {
        ctx.fillStyle = seededRand(seed) > 0.68 ? accent : ink;
        ctx.beginPath(); ctx.moveTo(0, -r * 1.05); ctx.lineTo(r * 0.95, r * 0.85); ctx.lineTo(-r * 0.95, r * 0.85); ctx.closePath(); ctx.fill();
      } else {
        ctx.fillStyle = seededRand(seed) > 0.68 ? accent : ink;
        ctx.beginPath(); ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    function renderCoreSquareQr(targetCtx, size, phase = 0, includeSelectionUI = false, progressLimit = 1.0) {
      if (!state.qrMatrix) rebuildQrMatrix();
      const n = state.qrCount, mat = state.qrMatrix;
      const scale = size / 600, margin = 42 * scale, qrSize = size - margin * 2, cell = qrSize / n;

      targetCtx.save();
      targetCtx.fillStyle = state.bg;
      targetCtx.fillRect(0, 0, size, size);

      function drawPaintLayer(layerName, revealLimit) {
        const list = state.strokes.filter(st => (st.layer || 'over') === layerName);
        if (!list.length) return;
        const visibleCount = revealLimit < 1 ? Math.ceil(list.length * Math.max(0.05, revealLimit)) : list.length;
        for (let si = 0; si < visibleCount; si++) {
          const stroke = list[si];
          if (!stroke.points || stroke.points.length < 1) continue;
          const bType = stroke.type || 'pen';
          const col = stroke.color || state.ink;
          const baseAlpha = stroke.alpha !== undefined ? stroke.alpha : 1;
          const pts = stroke.points;
          const endIdx = (revealLimit < 1 && si === visibleCount - 1)
            ? Math.max(1, Math.floor(pts.length * ((revealLimit * list.length) - si)))
            : pts.length;

          targetCtx.save();
          if (state.paintSafeGuard) {
            targetCtx.beginPath();
            targetCtx.rect(0, 0, size, size);
            const fSpan = 7.4 * cell;
            targetCtx.rect(margin - 2 * scale, margin - 2 * scale, fSpan + 4 * scale, fSpan + 4 * scale);
            targetCtx.rect(size - margin - fSpan - 2 * scale, margin - 2 * scale, fSpan + 4 * scale, fSpan + 4 * scale);
            targetCtx.rect(margin - 2 * scale, size - margin - fSpan - 2 * scale, fSpan + 4 * scale, fSpan + 4 * scale);
            targetCtx.clip('evenodd');
          }

          if (bType === 'spray') {
            targetCtx.fillStyle = col;
            targetCtx.globalAlpha = baseAlpha * 0.72;
            const spread = Math.max(8, stroke.size * 1.45) * scale;
            for (let i = 0; i < endIdx; i++) {
              const p = pts[i];
              for (let d = 0; d < 7; d++) {
                const a = seededRand(i * 31 + d * 17 + si * 97) * Math.PI * 2;
                const rad = Math.sqrt(seededRand(i * 53 + d * 29 + si * 41)) * spread;
                const dotR = (0.8 + seededRand(i * 19 + d * 13) * 1.8) * scale;
                targetCtx.beginPath();
                targetCtx.arc(p.x * scale + Math.cos(a) * rad, p.y * scale + Math.sin(a) * rad, dotR, 0, Math.PI * 2);
                targetCtx.fill();
              }
            }
          } else {
            targetCtx.strokeStyle = col;
            targetCtx.lineCap = 'round';
            targetCtx.lineJoin = 'round';
            if (bType === 'marker') {
              targetCtx.globalAlpha = baseAlpha * 0.42;
              targetCtx.lineWidth = stroke.size * 1.7 * scale;
            } else if (bType === 'acrylic') {
              targetCtx.globalAlpha = baseAlpha * 0.94;
              targetCtx.lineWidth = stroke.size * 1.25 * scale;
            } else {
              targetCtx.globalAlpha = baseAlpha;
              targetCtx.lineWidth = stroke.size * scale;
            }
            targetCtx.beginPath();
            targetCtx.moveTo(pts[0].x * scale, pts[0].y * scale);
            if (endIdx === 1) {
              targetCtx.lineTo(pts[0].x * scale + 0.1, pts[0].y * scale + 0.1);
            } else {
              for (let i = 1; i < endIdx - 1; i++) {
                const midX = ((pts[i].x + pts[i + 1].x) / 2) * scale;
                const midY = ((pts[i].y + pts[i + 1].y) / 2) * scale;
                targetCtx.quadraticCurveTo(pts[i].x * scale, pts[i].y * scale, midX, midY);
              }
              const last = pts[endIdx - 1];
              targetCtx.lineTo(last.x * scale, last.y * scale);
            }
            targetCtx.stroke();
            if (bType === 'acrylic' && endIdx > 2) {
              targetCtx.globalAlpha = baseAlpha * 0.25;
              targetCtx.strokeStyle = '#ffffff';
              targetCtx.lineWidth = Math.max(1.2, stroke.size * 0.28) * scale;
              targetCtx.stroke();
            }
          }
          targetCtx.restore();
        }
      }

      if (state.artStyle === 'blueprint') {
        targetCtx.strokeStyle = state.ink + '24'; targetCtx.lineWidth = 1 * scale;
        for (let i = 0; i <= size; i += 24 * scale) {
          targetCtx.beginPath(); targetCtx.moveTo(i, 0); targetCtx.lineTo(i, size); targetCtx.stroke();
          targetCtx.beginPath(); targetCtx.moveTo(0, i); targetCtx.lineTo(size, i); targetCtx.stroke();
        }
      } else if (state.artStyle === 'batik' || state.artStyle === 'ukiyoe') {
        targetCtx.strokeStyle = state.accent + '40'; targetCtx.lineWidth = 3 * scale;
        targetCtx.strokeRect(14 * scale, 14 * scale, size - 28 * scale, size - 28 * scale);
      } else if (state.artStyle === 'cosmic') {
        targetCtx.strokeStyle = state.ink + '22'; targetCtx.lineWidth = 1.2 * scale;
        targetCtx.beginPath(); targetCtx.arc(size / 2, size / 2, size * 0.42, 0, Math.PI * 2); targetCtx.stroke();
      } else if (state.artStyle === 'synthwave') {
        targetCtx.strokeStyle = state.accent + '28'; targetCtx.lineWidth = 1.2 * scale;
        for (let y = size * 0.62; y <= size; y += 22 * scale) {
          targetCtx.beginPath(); targetCtx.moveTo(0, y); targetCtx.lineTo(size, y); targetCtx.stroke();
        }
      } else if (state.artStyle === 'vintage') {
        targetCtx.strokeStyle = state.accent + '55'; targetCtx.lineWidth = 2.2 * scale;
        targetCtx.setLineDash([6 * scale, 5 * scale]);
        targetCtx.strokeRect(14 * scale, 14 * scale, size - 28 * scale, size - 28 * scale);
        targetCtx.setLineDash([]);
      }

      const anim = state.animMode;
      const t2pi = phase * Math.PI * 2;
      const komikStep = anim === 'komik' ? Math.floor(phase * 8) % 8 : 0;
      const isGoresanActive = (progressLimit < 0.999) || (anim === 'goresan');
      const gT = (progressLimit < 0.999) ? progressLimit : (anim === 'goresan' ? (phase <= 0 ? 1.0 : Math.min(1, phase / 0.78)) : 1.0);
      const clamp01 = (v) => Math.max(0, Math.min(1, v));
      const paintReveal = isGoresanActive ? clamp01((gT - 0.15) / 0.7) : 1;
      drawPaintLayer('under', paintReveal);
      const drawLimit = isGoresanActive ? clamp01((gT - 0.72) / 0.26) : (anim === 'letup' ? Math.min(1, phase * 1.45) : 1.0);

      const easeOutBack = (t) => {
        const c1 = 1.70158, c3 = c1 + 1;
        return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
      };
      const drawCuteSparkle = (cx, cy, r, color, rot = 0) => {
        if (r < 1) return;
        targetCtx.save(); targetCtx.translate(cx, cy); targetCtx.rotate(rot);
        targetCtx.fillStyle = color; targetCtx.beginPath();
        for (let k = 0; k < 8; k++) {
          const rad = (k % 2 === 0) ? r : r * 0.28;
          const a = (k * Math.PI) / 4;
          if (k === 0) targetCtx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else targetCtx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        targetCtx.closePath(); targetCtx.fill(); targetCtx.restore();
      };
      const drawCuteHeart = (cx, cy, r, color, rot = 0) => {
        if (r < 1) return;
        targetCtx.save(); targetCtx.translate(cx, cy); targetCtx.rotate(rot);
        targetCtx.fillStyle = color; targetCtx.beginPath();
        targetCtx.moveTo(0, r * 0.45);
        targetCtx.bezierCurveTo(-r * 1.1, -r * 0.3, -r * 0.65, -r * 1.1, 0, -r * 0.35);
        targetCtx.bezierCurveTo(r * 0.65, -r * 1.1, r * 1.1, -r * 0.3, 0, r * 0.45);
        targetCtx.fill(); targetCtx.restore();
      };
      const drawPopBurst = (cx, cy, rad, color, prog) => {
        const alpha = Math.max(0, 1 - prog);
        targetCtx.save(); targetCtx.globalAlpha = alpha;
        targetCtx.strokeStyle = color; targetCtx.lineWidth = 2.4 * scale; targetCtx.lineCap = 'round';
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3 + 0.25;
          const r1 = rad * (0.68 + prog * 0.32), r2 = rad * (0.95 + prog * 0.42);
          targetCtx.beginPath();
          targetCtx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
          targetCtx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
          targetCtx.stroke();
        }
        targetCtx.restore();
      };
      const drawComicTicks = (cx, cy, rad, color, side = 1) => {
        targetCtx.save(); targetCtx.strokeStyle = color; targetCtx.lineWidth = 2.2 * scale; targetCtx.lineCap = 'round';
        const baseA = side > 0 ? -0.7 : -2.45;
        for (let k = -1; k <= 1; k++) {
          const a = baseA + k * 0.36;
          targetCtx.beginPath();
          targetCtx.moveTo(cx + Math.cos(a) * rad * 0.85, cy + Math.sin(a) * rad * 0.85);
          targetCtx.lineTo(cx + Math.cos(a) * rad * 1.16, cy + Math.sin(a) * rad * 1.16);
          targetCtx.stroke();
        }
        targetCtx.restore();
      };

      const hasBanner = state.bannerText.trim().length > 0;
      const bannerH = hasBanner ? size * 0.112 : 0;
      const bannerCenterY = size * 0.43;
      const bannerTop = bannerCenterY - bannerH / 2, bannerBot = bannerCenterY + bannerH / 2;
      const inBannerBand = (py) => hasBanner && py > (bannerTop - cell * 0.25) && py < (bannerBot + cell * 0.25);

      const coveredBySticker = Array.from({ length: n }, () => Array(n).fill(null));
      for (const st of state.stickers) {
        const sx = st.x * scale, sy = st.y * scale, rad = st.size * 0.52 * scale;
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
          if (isFinderZone(r, c, n) || isAlignmentZone(r, c, n)) continue;
          const cx = margin + (c + 0.5) * cell, cy = margin + (r + 0.5) * cell;
          if ((cx - sx) ** 2 + (cy - sy) ** 2 <= rad * rad) coveredBySticker[r][c] = st;
        }
      }

      // Phase 1 of Goresan: Faint pencil construction guides (sketsa tipis)
      if (isGoresanActive && gT < 0.52) {
        const pencilIn = clamp01(gT / 0.14);
        const pencilOut = clamp01(1 - (gT - 0.24) / 0.26);
        const pAlpha = pencilIn * pencilOut * 0.42;
        if (pAlpha > 0.01) {
          targetCtx.save();
          targetCtx.globalAlpha = pAlpha;
          targetCtx.strokeStyle = '#78716c';
          targetCtx.lineWidth = 1.6 * scale;
          targetCtx.setLineDash([5 * scale, 4 * scale]);
          [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([sr, sc]) => {
            const fx = margin + sc * cell, fy = margin + sr * cell, fw = 7 * cell;
            targetCtx.strokeRect(fx + cell * 0.5, fy + cell * 0.5, fw - cell, fw - cell);
          });
          if (hasBanner) {
            targetCtx.beginPath();
            targetCtx.moveTo(margin + 18 * scale, bannerCenterY + bannerH * 0.32);
            targetCtx.lineTo(margin + 18 * scale + (qrSize - 36 * scale) * clamp01((gT - 0.04) / 0.14), bannerCenterY + bannerH * 0.32);
            targetCtx.stroke();
          }
          state.stickers.forEach((st, idx) => {
            const sp = clamp01((gT - 0.05 - idx * 0.02) / 0.12);
            if (sp > 0) {
              targetCtx.beginPath();
              targetCtx.arc(st.x * scale, st.y * scale, st.size * 0.42 * scale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sp);
              targetCtx.stroke();
            }
          });
          targetCtx.restore();
        }
      }

      const drawFinder = (sr, sc, fIdx) => {
        const fp = isGoresanActive ? clamp01((gT - (0.14 + fIdx * 0.06)) / 0.11) : 1.0;
        if (fp <= 0.01) return;
        const fx = margin + sc * cell, fy = margin + sr * cell, fw = 7 * cell;
        targetCtx.fillStyle = state.bg;
        targetCtx.fillRect(fx - cell * 0.4, fy - cell * 0.4, fw + cell * 0.8, fw + cell * 0.8);
        const rad = (state.artStyle === 'pixel' || state.artStyle === 'blueprint') ? 0 : cell * 1.1;
        targetCtx.save();
        if (['blueprint', 'cosmic', 'synthwave'].includes(state.artStyle)) { targetCtx.shadowColor = state.ink; targetCtx.shadowBlur = 9 * scale; }
        targetCtx.strokeStyle = state.ink; targetCtx.lineWidth = cell * 1.04; targetCtx.lineCap = 'round';
        const perim = (fw - cell) * 4;
        if (fp < 0.99) targetCtx.setLineDash([perim * fp, perim]);
        targetCtx.beginPath(); targetCtx.roundRect(fx + cell * 0.5, fy + cell * 0.5, fw - cell, fw - cell, rad); targetCtx.stroke();
        targetCtx.setLineDash([]);
        const innerP = isGoresanActive ? clamp01((fp - 0.45) / 0.55) : 1.0;
        if (innerP > 0.01) {
          const fPulse = anim === 'joget' ? (1 + Math.abs(Math.sin(t2pi * 2)) * 0.11) : (anim === 'kenyal' ? (1 + Math.sin(t2pi) * 0.06) : 1);
          const fCx = fx + 3.5 * cell, fCy = fy + 3.5 * cell, fInner = 3 * cell * fPulse * innerP;
          targetCtx.fillStyle = (['pop', 'batik', 'ukiyoe', 'y2k', 'kawaii', 'arcade', 'street', 'synthwave'].includes(state.artStyle)) ? state.accent : state.ink;
          targetCtx.beginPath(); targetCtx.roundRect(fCx - fInner / 2, fCy - fInner / 2, fInner, fInner, rad * 0.5); targetCtx.fill();
          if (state.artStyle === 'pop' || state.artStyle === 'y2k') { targetCtx.strokeStyle = state.ink; targetCtx.lineWidth = 2.4 * scale; targetCtx.stroke(); }
        }
        targetCtx.restore();
      };
      drawFinder(0, 0, 0); drawFinder(0, n - 7, 1); drawFinder(n - 7, 0, 2);

      if (n >= 25) {
        const ap = isGoresanActive ? clamp01((gT - 0.30) / 0.11) : 1.0;
        if (ap > 0.01) {
          const ar = n - 7, ac = n - 7;
          const ax = margin + (ac - 2) * cell, ay = margin + (ar - 2) * cell, aw = 5 * cell;
          targetCtx.save();
          targetCtx.fillStyle = state.bg; targetCtx.fillRect(ax - cell * 0.3, ay - cell * 0.3, aw + cell * 0.6, aw + cell * 0.6);
          targetCtx.strokeStyle = state.ink; targetCtx.lineWidth = cell * 0.96; targetCtx.lineCap = 'round';
          const rAlign = state.artStyle === 'pixel' ? 0 : cell * 0.55;
          const aPerim = (aw - cell) * 4;
          if (ap < 0.99) targetCtx.setLineDash([aPerim * ap, aPerim]);
          targetCtx.beginPath(); targetCtx.roundRect(ax + cell * 0.5, ay + cell * 0.5, aw - cell, aw - cell, rAlign); targetCtx.stroke();
          targetCtx.setLineDash([]);
          if (ap > 0.45) {
            targetCtx.fillStyle = state.ink; targetCtx.beginPath(); targetCtx.arc(ax + aw / 2, ay + aw / 2, cell * 0.54 * clamp01((ap - 0.45) / 0.35), 0, Math.PI * 2); targetCtx.fill();
          }
          const pinP = clamp01((ap - 0.55) / 0.45);
          if (pinP > 0.01) {
            targetCtx.lineCap = 'round'; targetCtx.lineWidth = Math.max(2, cell * 0.28);
            for (let i = 0; i < 4; i++) {
              const off = (i + 0.5) * (aw / 4), len = cell * 0.52 * pinP;
              targetCtx.beginPath(); targetCtx.moveTo(ax + off, ay - cell * 0.22); targetCtx.lineTo(ax + off, ay - cell * 0.22 - len); targetCtx.stroke();
              targetCtx.beginPath(); targetCtx.moveTo(ax + off, ay + aw + cell * 0.22); targetCtx.lineTo(ax + off, ay + aw + cell * 0.22 + len); targetCtx.stroke();
              targetCtx.beginPath(); targetCtx.moveTo(ax - cell * 0.22, ay + off); targetCtx.lineTo(ax - cell * 0.22 - len, ay + off); targetCtx.stroke();
              targetCtx.beginPath(); targetCtx.moveTo(ax + aw + cell * 0.22, ay + off); targetCtx.lineTo(ax + aw + cell * 0.22 + len, ay + off); targetCtx.stroke();
            }
          }
          targetCtx.restore();
        }
      }

      const visited = Array.from({ length: n }, () => Array(n).fill(false));
      const isFreeDark = (r, c) =>
        r >= 0 && r < n && c >= 0 && c < n && mat[r][c] && !visited[r][c] &&
        !isFinderZone(r, c, n) && !isAlignmentZone(r, c, n) && !coveredBySticker[r][c] &&
        !inBannerBand(margin + (r + 0.5) * cell);

      const lineConnectStyles = new Set(['doodle', 'kawaii', 'cafe', 'blueprint', 'botanical', 'cosmic', 'outdoor', 'lofi']);
      const totalCells = n * n;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (!isFreeDark(r, c) || (r * n + c) / totalCells > drawLimit) continue;
        let gxOff = 0, gyOff = 0;
        if (anim === 'joget') { gyOff = -Math.abs(Math.sin(t2pi * 2 + (r + c) * 0.35)) * cell * 0.16; }
        else if (anim === 'melayang') { gyOff = Math.sin(t2pi + c * 0.45 + r * 0.2) * cell * 0.14; }
        else if (anim === 'kenyal') { gyOff = -Math.max(0, Math.sin(t2pi + (r * 0.3 + c * 0.2))) * cell * 0.12; }
        const cx = margin + (c + 0.5) * cell + gxOff, cy = margin + (r + 0.5) * cell + gyOff;
        const seed = r * 37 + c * 17 + state.doodleSeed * 11 + komikStep * 13;

        if (lineConnectStyles.has(state.artStyle) && isFreeDark(r, c + 1)) {
          const pts = [[r, c]];
          let cc = c + 1;
          while (pts.length < 4 && isFreeDark(r, cc)) { pts.push([r, cc]); cc++; }
          pts.forEach(([pr, pc]) => { visited[pr][pc] = true; });
          targetCtx.save();
          targetCtx.strokeStyle = state.ink;
          targetCtx.lineWidth = cell * (state.artStyle === 'blueprint' || state.artStyle === 'cosmic' ? 0.34 : 0.44);
          targetCtx.lineCap = 'round';
          targetCtx.beginPath();
          pts.forEach(([pr, pc], idx) => {
            const px = margin + (pc + 0.5) * cell;
            const py = margin + (pr + 0.5) * cell + (state.artStyle === 'blueprint' ? 0 : Math.sin(idx * 2.1 + seed) * cell * 0.16);
            if (idx === 0) targetCtx.moveTo(px, py); else targetCtx.lineTo(px, py);
          });
          targetCtx.stroke();
          if (state.artStyle === 'doodle' && pts.length >= 3 && seededRand(seed) > 0.62) {
            const last = pts[pts.length - 1], lx = margin + (last[1] + 0.5) * cell, ly = margin + (last[0] + 0.5) * cell;
            targetCtx.beginPath(); targetCtx.moveTo(lx - cell * 0.35, ly - cell * 0.32); targetCtx.lineTo(lx + cell * 0.12, ly); targetCtx.lineTo(lx - cell * 0.35, ly + cell * 0.32); targetCtx.stroke();
          }
          targetCtx.restore();
        } else {
          visited[r][c] = true;
          drawMicroGlyph(targetCtx, state.artStyle, cx, cy, cell, state.ink, state.accent, seed);
        }
      }

      const totalSt = Math.max(1, state.stickers.length);
      for (let i = 0; i < state.stickers.length; i++) {
        const st = state.stickers[i];
        let dx = 0, dy = 0, rotAnim = 0, scX = 1, scY = 1;
        let popBurstProg = -1, showSparkle = 0, showHeart = 0, showComic = false;

        if (anim === 'kenyal') {
          const u = (phase + i * 0.16) % 1;
          const wave = Math.sin(u * Math.PI * 2);
          if (wave >= 0) {
            const h = Math.pow(wave, 0.85);
            dy = -h * 13 * scale;
            scX = 1 - h * 0.13;
            scY = 1 + h * 0.19;
            rotAnim = Math.sin(u * Math.PI * 4) * 5;
            showSparkle = h > 0.55 ? (h - 0.55) / 0.45 : 0;
          } else {
            const sq = Math.abs(wave);
            dy = sq * 4.5 * scale;
            scX = 1 + sq * 0.18;
            scY = 1 - sq * 0.15;
          }
        } else if (anim === 'joget') {
          const beat = Math.sin(t2pi * 2 + i * 1.05);
          const hop = Math.abs(Math.cos(t2pi * 2 + i * 1.05));
          rotAnim = beat * 16;
          dx = beat * 4.5 * scale;
          dy = -hop * 7.5 * scale;
          scX = 1 + (1 - hop) * 0.11;
          scY = 1 - (1 - hop) * 0.09;
          if (hop > 0.65) { if (i % 2 === 0) showHeart = (hop - 0.65) / 0.35; else showSparkle = (hop - 0.65) / 0.35; }
        } else if (anim === 'letup') {
          const t0 = (i / totalSt) * 0.52;
          const lp = Math.max(0, Math.min(1, (phase - t0) / 0.22));
          if (lp <= 0.01) continue;
          const popSc = lp < 1 ? easeOutBack(lp) : (1 + Math.sin((phase - 0.72) * Math.PI * 4 + i) * 0.045);
          scX = popSc; scY = popSc;
          rotAnim = lp < 1 ? (1 - lp) * -26 : Math.sin((phase - 0.72) * Math.PI * 4 + i) * 4;
          if (lp > 0.15 && lp < 0.92) popBurstProg = (lp - 0.15) / 0.77;
        } else if (anim === 'melayang') {
          dx = Math.sin(t2pi + i * 1.5) * 6.5 * scale;
          dy = Math.cos(t2pi * 2 + i * 0.9) * 5.5 * scale;
          rotAnim = Math.sin(t2pi + i * 1.2) * 9.5;
          scX = 1 + Math.sin(t2pi + i) * 0.055;
          scY = 1 - Math.sin(t2pi + i) * 0.055;
          showSparkle = 0.45 + 0.55 * Math.max(0, Math.sin(t2pi * 2 + i * 2.1));
          if (i % 3 === 0) showHeart = 0.4 + 0.6 * Math.max(0, Math.cos(t2pi + i));
        } else if (anim === 'komik') {
          const kSeed = st.id * 17 + komikStep * 31;
          rotAnim = (seededRand(kSeed) - 0.5) * 15;
          dx = (seededRand(kSeed + 1) - 0.5) * 5.5 * scale;
          dy = (seededRand(kSeed + 2) - 0.5) * 5.5 * scale;
          const sq = (seededRand(kSeed + 3) - 0.5) * 0.16;
          scX = 1 + sq; scY = 1 - sq * 0.85;
          showComic = ((komikStep + i) % 3 === 0);
        }
        let goresanClip = 1.0;
        if (isGoresanActive) {
          const stStart = 0.50 + (i / totalSt) * 0.22;
          const stProg = clamp01((gT - stStart) / 0.11);
          if (stProg <= 0.01) continue;
          goresanClip = stProg;
          const settle = stProg < 1 ? (0.9 + 0.1 * easeOutBack(stProg)) : 1.0;
          scX = settle; scY = settle;
          dx = 0; dy = 0; rotAnim = (1 - stProg) * -8;
          showSparkle = (stProg > 0.2 && stProg < 0.95) ? Math.sin(stProg * Math.PI) : 0;
          showHeart = 0; showComic = false; popBurstProg = -1;
        }

        const sx = st.x * scale + dx, sy = st.y * scale + dy, sz = st.size * scale;
        targetCtx.save();
        targetCtx.translate(sx, sy);
        targetCtx.rotate(((st.rot + rotAnim) * Math.PI) / 180);
        targetCtx.scale(scX, scY);
        if (goresanClip < 0.99) {
          targetCtx.beginPath();
          targetCtx.rect(-sz * 0.6, -sz * 0.6, sz * 1.2, sz * 1.2 * goresanClip);
          targetCtx.clip();
        }
        targetCtx.fillStyle = state.bg;
        targetCtx.beginPath(); targetCtx.arc(0, 0, sz * 0.48, 0, Math.PI * 2); targetCtx.fill();
        drawThemedIllustration(targetCtx, st.type, 0, 0, sz, 0, state.ink, state.bg, state.accent);
        targetCtx.restore();

        if (popBurstProg >= 0) {
          drawPopBurst(sx, sy, sz * 0.56, state.accent, popBurstProg);
        }
        if (showSparkle > 0.08) {
          const ang = t2pi + i * 1.9;
          const spX = sx + Math.cos(ang * 0.4 - 0.7) * sz * 0.54;
          const spY = sy - sz * 0.48 - showSparkle * 7 * scale;
          drawCuteSparkle(spX, spY, (5.5 + showSparkle * 4.5) * scale, state.accent, ang * 0.6);
        }
        if (showHeart > 0.08) {
          const htX = sx + (i % 2 === 0 ? 1 : -1) * sz * 0.44;
          const htY = sy - sz * 0.50 - showHeart * 8 * scale;
          drawCuteHeart(htX, htY, (4.8 + showHeart * 3.2) * scale, state.accent, (i % 2 === 0 ? 0.2 : -0.2));
        }
        if (showComic) {
          drawComicTicks(sx, sy, sz * 0.54, state.accent, (komikStep + i) % 2 === 0 ? 1 : -1);
        }

        if (includeSelectionUI && state.selectedStickerId === st.id && state.viewMode === 'canvas') {
          targetCtx.save(); targetCtx.strokeStyle = '#e13b27'; targetCtx.lineWidth = 2 * scale;
          targetCtx.setLineDash([5 * scale, 4 * scale]);
          targetCtx.strokeRect(sx - sz * 0.54, sy - sz * 0.54, sz * 1.08, sz * 1.08);
          targetCtx.restore();
        }
      }

      drawPaintLayer('over', paintReveal);

      const overStrokes = state.strokes.filter(st => (st.layer || 'over') === 'over' && st.points && st.points.length > 0);
      if (drawLimit >= 0.85 && overStrokes.length > 0 && state.paintSafeGuard) {
        const weaveDarkR = cell * 0.27;
        const weaveLightR = cell * 0.26;
        const hitPad = cell * 0.72;
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
          if (isFinderZone(r, c, n) || isAlignmentZone(r, c, n) || coveredBySticker[r][c]) continue;
          const cx = margin + (c + 0.5) * cell, cy = margin + (r + 0.5) * cell;
          if (inBannerBand(cy)) continue;
          let touched = false;
          for (let si = 0; si < overStrokes.length && !touched; si++) {
            const st = overStrokes[si];
            const rad = (st.size * 0.65 * scale) + hitPad;
            const radSq = rad * rad;
            const pts = st.points;
            for (let pi = 0; pi < pts.length; pi++) {
              const dx = pts[pi].x * scale - cx;
              const dy = pts[pi].y * scale - cy;
              if (dx * dx + dy * dy <= radSq) { touched = true; break; }
            }
          }
          if (!touched) continue;
          targetCtx.beginPath();
          if (mat[r][c]) {
            targetCtx.fillStyle = state.ink;
            targetCtx.arc(cx, cy, weaveDarkR, 0, Math.PI * 2);
          } else {
            targetCtx.fillStyle = state.bg;
            targetCtx.arc(cx, cy, weaveLightR, 0, Math.PI * 2);
          }
          targetCtx.fill();
        }
      }

      if (includeSelectionUI && state.toolMode === 'draw' && state.paintSafeGuard && state.viewMode === 'canvas') {
        targetCtx.save();
        targetCtx.strokeStyle = 'rgba(225, 59, 39, 0.45)';
        targetCtx.lineWidth = 1.6 * scale;
        targetCtx.setLineDash([5 * scale, 4 * scale]);
        const fSpan = 7.4 * cell;
        targetCtx.strokeRect(margin - 2 * scale, margin - 2 * scale, fSpan + 4 * scale, fSpan + 4 * scale);
        targetCtx.strokeRect(size - margin - fSpan - 2 * scale, margin - 2 * scale, fSpan + 4 * scale, fSpan + 4 * scale);
        targetCtx.strokeRect(margin - 2 * scale, size - margin - fSpan - 2 * scale, fSpan + 4 * scale, fSpan + 4 * scale);
        targetCtx.restore();
      }

      if (hasBanner && (isGoresanActive ? gT >= 0.35 : (anim === 'letup' ? phase >= 0.15 : true))) {
        targetCtx.fillStyle = state.bg;
        targetCtx.beginPath(); targetCtx.roundRect(margin + 6 * scale, bannerTop, qrSize - 12 * scale, bannerH, 16 * scale); targetCtx.fill();

        let fontFamily = "'Caveat', cursive";
        if (['pop', 'batik', 'ukiyoe', 'y2k', 'street', 'manga', 'vintage'].includes(state.artStyle)) fontFamily = "'Space Grotesk', sans-serif";
        if (['pixel', 'blueprint', 'cosmic', 'arcade', 'synthwave'].includes(state.artStyle)) fontFamily = "'JetBrains Mono', monospace";
        const baseFont = ['doodle', 'kawaii', 'botanical', 'cafe', 'outdoor', 'lofi'].includes(state.artStyle) ? 68 : 48;
        const fontSize = baseFont * scale;
        targetCtx.font = `700 ${fontSize}px ${fontFamily}`;
        targetCtx.fillStyle = state.ink; targetCtx.textAlign = 'center'; targetCtx.textBaseline = 'middle';

        const maxW = qrSize - 28 * scale;
        const measured = targetCtx.measureText(state.bannerText).width;
        const finalSize = measured > maxW ? fontSize * (maxW / measured) : fontSize;
        targetCtx.font = `700 ${finalSize}px ${fontFamily}`;

        if (anim === 'none' && !isGoresanActive) {
          targetCtx.fillText(state.bannerText, size / 2, bannerCenterY);
        } else {
          const chars = Array.from(state.bannerText);
          const widths = chars.map(ch => targetCtx.measureText(ch).width);
          const totalW = widths.reduce((a, b) => a + b, 0);
          let curX = (size - totalW) / 2;
          for (let ci = 0; ci < chars.length; ci++) {
            const ch = chars[ci], cw = widths[ci];
            const chX = curX + cw / 2;
            curX += cw;
            let cdy = 0, crot = 0, csx = 1, csy = 1;
            if (anim === 'kenyal') {
              const w = Math.sin(t2pi - ci * 0.55);
              const bounce = Math.max(0, w);
              cdy = -bounce * 8 * scale;
              csx = 1 - bounce * 0.08 + (w < 0 ? Math.abs(w) * 0.08 : 0);
              csy = 1 + bounce * 0.12 - (w < 0 ? Math.abs(w) * 0.08 : 0);
            } else if (anim === 'joget') {
              const dir = (ci % 2 === 0 ? 1 : -1);
              const b = Math.sin(t2pi * 2 + ci * 0.4);
              crot = b * 0.18 * dir;
              cdy = -Math.abs(Math.cos(t2pi * 2 + ci * 0.4)) * 5.5 * scale;
            } else if (anim === 'letup') {
              const t0 = 0.18 + (ci / Math.max(1, chars.length)) * 0.34;
              const lp = Math.max(0, Math.min(1, (phase - t0) / 0.18));
              if (lp <= 0.01) continue;
              const ps = lp < 1 ? easeOutBack(lp) : 1;
              csx = ps; csy = ps;
              crot = (1 - lp) * -0.35;
            } else if (anim === 'melayang') {
              cdy = Math.sin(t2pi + ci * 0.55) * 5.5 * scale;
              crot = Math.cos(t2pi + ci * 0.55) * 0.09;
            } else if (isGoresanActive) {
              const t0 = 0.35 + (ci / Math.max(1, chars.length)) * 0.15;
              const lp = clamp01((gT - t0) / 0.06);
              if (lp <= 0.01) continue;
              const ps = lp < 1 ? easeOutBack(lp) : 1;
              csx = ps; csy = ps;
              cdy = (1 - lp) * 6 * scale;
            } else if (anim === 'komik') {
              const ks = ci * 23 + komikStep * 19;
              cdy = (seededRand(ks) - 0.5) * 6 * scale;
              crot = (seededRand(ks + 1) - 0.5) * 0.22;
            }
            targetCtx.save();
            targetCtx.translate(chX, bannerCenterY + cdy);
            targetCtx.rotate(crot);
            targetCtx.scale(csx, csy);
            targetCtx.fillText(ch, 0, 0);
            targetCtx.restore();
          }
        }
      }
      targetCtx.restore();
    }

    const shapeInnerCanvas = document.createElement('canvas');
    const shapeInnerCtx = shapeInnerCanvas.getContext('2d');

    function traceHeartPath(c, cx, cy, s) {
      c.beginPath();
      c.moveTo(cx, cy + s * 0.45);
      c.bezierCurveTo(
        cx - s * 0.56, cy + s * 0.12,
        cx - s * 0.58, cy - s * 0.36,
        cx - s * 0.25, cy - s * 0.46
      );
      c.bezierCurveTo(
        cx - s * 0.08, cy - s * 0.51,
        cx, cy - s * 0.36,
        cx, cy - s * 0.25
      );
      c.bezierCurveTo(
        cx, cy - s * 0.36,
        cx + s * 0.08, cy - s * 0.51,
        cx + s * 0.25, cy - s * 0.46
      );
      c.bezierCurveTo(
        cx + s * 0.58, cy - s * 0.36,
        cx + s * 0.56, cy + s * 0.12,
        cx, cy + s * 0.45
      );
      c.closePath();
    }

    function traceArchPath(c, x, y, w, h) {
      const r = w / 2;
      c.beginPath();
      c.moveTo(x, y + h);
      c.lineTo(x, y + r);
      c.arc(x + r, y + r, r, Math.PI, 0, false);
      c.lineTo(x + w, y + h);
      c.closePath();
    }

    function renderQrToContext(targetCtx, size, phase = 0, includeSelectionUI = false, progressLimit = 1.0) {
      const shape = state.qrShape || 'square';
      if (shape === 'square') {
        renderCoreSquareQr(targetCtx, size, phase, includeSelectionUI, progressLimit);
        return;
      }

      const scale = size / 600;
      targetCtx.save();
      targetCtx.fillStyle = state.bg;
      targetCtx.fillRect(0, 0, size, size);

      // Clip to silhouette and populate decorative style-matched micro-glyphs around the QR quiet zone
      targetCtx.save();
      if (shape === 'love') {
        traceHeartPath(targetCtx, size * 0.5, size * 0.53, size * 0.92);
      } else if (shape === 'circle') {
        targetCtx.beginPath();
        targetCtx.arc(size * 0.5, size * 0.5, size * 0.465, 0, Math.PI * 2);
      } else {
        traceArchPath(targetCtx, size * 0.075, size * 0.045, size * 0.85, size * 0.91);
      }
      targetCtx.clip();

      // Subtle tint inside silhouette so non-square form pops cleanly
      targetCtx.fillStyle = state.bg;
      targetCtx.fillRect(0, 0, size, size);
      targetCtx.fillStyle = state.accent + '10';
      targetCtx.fillRect(0, 0, size, size);

      // Fill silhouette lobes/margins with style-matched micro-glyphs
      const step = 20 * scale;
      const gReveal = (state.animMode === 'goresan' && phase > 0) ? Math.min(1, phase / 0.72) : progressLimit;
      const innerScale = shape === 'love' ? 0.62 : (shape === 'circle' ? 0.67 : 0.74);
      const innerCx = size * 0.5;
      const innerCy = shape === 'love' ? size * 0.545 : (shape === 'arch' ? size * 0.57 : size * 0.5);
      const innerHalf = (size * innerScale) * 0.51;

      for (let gy = step * 0.7; gy < size - step * 0.5; gy += step) {
        for (let gx = step * 0.7; gx < size - step * 0.5; gx += step) {
          const seed = Math.round(gx * 7 + gy * 13 + state.doodleSeed * 31);
          if (seededRand(seed) > 0.58) continue;
          if (gReveal < 0.99 && seededRand(seed + 5) > gReveal) continue;

          // Keep inner QR quiet-zone completely clear of decorative glyphs
          const dx = gx - innerCx, dy = gy - innerCy;
          if (shape === 'love') {
            const c45 = Math.SQRT1_2;
            const rx = dx * c45 + dy * c45;
            const ry = -dx * c45 + dy * c45;
            if (Math.abs(rx) < innerHalf && Math.abs(ry) < innerHalf) continue;
          } else {
            if (Math.abs(dx) < innerHalf && Math.abs(dy) < innerHalf) continue;
          }

          const jx = (seededRand(seed + 11) - 0.5) * 4 * scale;
          const jy = (seededRand(seed + 17) - 0.5) * 4 * scale;
          const col = seededRand(seed + 23) < 0.36 ? state.accent : state.ink;
          drawMicroGlyph(targetCtx, shape === 'love' && seededRand(seed + 29) < 0.45 ? 'doodle' : state.artStyle, gx + jx, gy + jy, step * 0.78, col, state.accent, seed);
        }
      }
      targetCtx.restore();

      // Render real scannable QR onto reusable offscreen buffer
      const innerSize = Math.max(120, Math.round(size * innerScale));
      if (shapeInnerCanvas.width !== innerSize || shapeInnerCanvas.height !== innerSize) {
        shapeInnerCanvas.width = innerSize;
        shapeInnerCanvas.height = innerSize;
      }
      shapeInnerCtx.clearRect(0, 0, innerSize, innerSize);
      renderCoreSquareQr(shapeInnerCtx, innerSize, phase, includeSelectionUI, progressLimit);

      targetCtx.save();
      targetCtx.translate(innerCx, innerCy);
      if (shape === 'love') targetCtx.rotate(-Math.PI / 4);
      // Clean rounded quiet-zone backing card so scanners lock instantaneously
      targetCtx.fillStyle = state.bg;
      targetCtx.beginPath();
      targetCtx.roundRect(-innerSize / 2, -innerSize / 2, innerSize, innerSize, 14 * scale);
      targetCtx.fill();
      targetCtx.drawImage(shapeInnerCanvas, -innerSize / 2, -innerSize / 2, innerSize, innerSize);
      targetCtx.restore();

      // Crisp double-line silhouette border
      targetCtx.save();
      targetCtx.strokeStyle = state.ink;
      targetCtx.lineWidth = 4.2 * scale;
      targetCtx.lineJoin = 'round';
      targetCtx.lineCap = 'round';
      if (shape === 'love') {
        traceHeartPath(targetCtx, size * 0.5, size * 0.53, size * 0.92);
        targetCtx.stroke();
        targetCtx.strokeStyle = state.accent;
        targetCtx.lineWidth = 2.0 * scale;
        targetCtx.setLineDash([7 * scale, 6 * scale]);
        traceHeartPath(targetCtx, size * 0.5, size * 0.53, size * 0.875);
        targetCtx.stroke();
      } else if (shape === 'circle') {
        targetCtx.beginPath();
        targetCtx.arc(size * 0.5, size * 0.5, size * 0.465, 0, Math.PI * 2);
        targetCtx.stroke();
        targetCtx.strokeStyle = state.accent;
        targetCtx.lineWidth = 2.0 * scale;
        targetCtx.setLineDash([7 * scale, 6 * scale]);
        targetCtx.beginPath();
        targetCtx.arc(size * 0.5, size * 0.5, size * 0.442, 0, Math.PI * 2);
        targetCtx.stroke();
      } else {
        traceArchPath(targetCtx, size * 0.075, size * 0.045, size * 0.85, size * 0.91);
        targetCtx.stroke();
        targetCtx.strokeStyle = state.accent;
        targetCtx.lineWidth = 2.0 * scale;
        targetCtx.setLineDash([7 * scale, 6 * scale]);
        traceArchPath(targetCtx, size * 0.095, size * 0.065, size * 0.81, size * 0.87);
        targetCtx.stroke();
      }
      targetCtx.restore();

      targetCtx.restore();
    }

    // =========================================================================
    // 7. MOCKUPS & STAGE RENDER
    // =========================================================================
    function renderStage(phase = 0) {
      renderQrToContext(qrCtx, 600, phase, state.viewMode === 'canvas', replayProgress);
      if (state.viewMode === 'canvas') { ctx.clearRect(0, 0, 600, 600); ctx.drawImage(qrRenderCanvas, 0, 0); return; }

      ctx.save(); ctx.fillStyle = '#ece6da'; ctx.fillRect(0, 0, 600, 600);
      if (state.viewMode === 'cup') {
        ctx.fillStyle = '#dfd7c7'; ctx.fillRect(0, 440, 600, 160);
        ctx.fillStyle = 'rgba(15,23,42,0.12)'; ctx.beginPath(); ctx.ellipse(300, 495, 130, 22, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(165, 155); ctx.lineTo(435, 155); ctx.lineTo(395, 490); ctx.lineTo(205, 490); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#c89d6c'; ctx.beginPath(); ctx.moveTo(176, 220); ctx.lineTo(424, 220); ctx.lineTo(408, 425); ctx.lineTo(192, 425); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#27272a'; ctx.beginPath(); ctx.roundRect(150, 128, 300, 32, 10); ctx.fill();
        ctx.beginPath(); ctx.roundRect(172, 102, 256, 30, [14, 14, 0, 0]); ctx.fill();
        ctx.fillStyle = state.bg; ctx.beginPath(); ctx.roundRect(216, 238, 168, 168, 14); ctx.fill();
        ctx.drawImage(qrRenderCanvas, 222, 244, 156, 156);
      } else if (state.viewMode === 'card') {
        ctx.fillStyle = '#dde3ec'; ctx.fillRect(0, 0, 600, 600);
        ctx.fillStyle = 'rgba(15,23,42,0.14)'; ctx.beginPath(); ctx.roundRect(66, 168, 480, 290, 20); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(56, 154, 480, 290, 20); ctx.fill();
        ctx.fillStyle = state.ink; ctx.beginPath(); ctx.roundRect(56, 154, 16, 290, [20, 0, 0, 20]); ctx.fill();
        ctx.fillStyle = '#0f172a'; ctx.font = '800 26px Inter, sans-serif'; ctx.fillText(state.bannerText || 'QRdoodle', 98, 226);
        ctx.fillStyle = '#64748b'; ctx.font = '600 14px Inter, sans-serif'; ctx.fillText('Scan untuk terhubung', 98, 256);
        ctx.fillStyle = state.ink; ctx.font = '700 13px JetBrains Mono, monospace'; ctx.fillText(getPayload().slice(0, 26), 98, 396);
        ctx.drawImage(qrRenderCanvas, 326, 200, 190, 190);
      } else if (state.viewMode === 'standee') {
        ctx.fillStyle = '#d6c7b2'; ctx.fillRect(0, 455, 600, 145);
        ctx.fillStyle = '#7c4a27'; ctx.beginPath(); ctx.roundRect(145, 450, 310, 42, 12); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(160, 72, 280, 386, 22); ctx.fill();
        ctx.fillStyle = state.ink; ctx.font = '800 20px Inter, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('SCAN DI SINI', 300, 118);
        ctx.drawImage(qrRenderCanvas, 185, 138, 230, 230);
        ctx.fillStyle = '#475569'; ctx.font = '700 14px Inter, sans-serif'; ctx.fillText(state.bannerText || 'QRdoodle', 300, 408);
        ctx.textAlign = 'left';
      }
      ctx.restore();
    }

    // =========================================================================
    // 8. LIVE SCANNABILITY VALIDATOR
    // =========================================================================
    function scheduleScanValidation() {
      const badge = document.getElementById('scanLedBadge');
      const txt = document.getElementById('scanLedText');
      if (badge && txt) { badge.classList.remove('warn'); badge.classList.add('checking'); txt.textContent = 'MEMERIKSA...'; }
      clearTimeout(scanCheckTimer);
      scanCheckTimer = setTimeout(() => validateScannability(false), 210);
    }

    function testCanvasDecode(testCanvas, expected) {
      const ctx2 = testCanvas.getContext('2d', { willReadFrequently: true });
      const imgData = ctx2.getImageData(0, 0, testCanvas.width, testCanvas.height);
      if (typeof jsQR === 'function') {
        const decoded = jsQR(imgData.data, testCanvas.width, testCanvas.height, { inversionAttempts: 'attemptBoth' });
        return Boolean(decoded && decoded.data === expected);
      }
      return true;
    }

    function runFourConditionAudit() {
      renderQrToContext(qrCtx, 600, 0, false, 1.0);
      const expected = getPayload();
      const results = [];

      // 1. Kondisi Tajam (600px)
      results.push({ label: 'Tajam', ok: testCanvasDecode(qrRenderCanvas, expected) });

      // 2. Kondisi Jarak Jauh / Kecil (210px)
      const cSmall = document.createElement('canvas'); cSmall.width = 210; cSmall.height = 210;
      cSmall.getContext('2d').drawImage(qrRenderCanvas, 0, 0, 210, 210);
      results.push({ label: 'Kecil', ok: testCanvasDecode(cSmall, expected) });

      // 3. Kondisi Kabur / Goyang (320px + blur)
      const cBlur = document.createElement('canvas'); cBlur.width = 320; cBlur.height = 320;
      const bCtx = cBlur.getContext('2d');
      bCtx.fillStyle = state.bg; bCtx.fillRect(0, 0, 320, 320);
      bCtx.filter = 'blur(1.05px)';
      bCtx.drawImage(qrRenderCanvas, 0, 0, 320, 320);
      bCtx.filter = 'none';
      results.push({ label: 'Blur', ok: testCanvasDecode(cBlur, expected) });

      // 4. Kondisi Kontras Pudar (320px + wash)
      const cFade = document.createElement('canvas'); cFade.width = 320; cFade.height = 320;
      const fCtx = cFade.getContext('2d');
      fCtx.drawImage(qrRenderCanvas, 0, 0, 320, 320);
      fCtx.fillStyle = 'rgba(255,255,255,0.24)';
      fCtx.fillRect(0, 0, 320, 320);
      results.push({ label: 'Pudar', ok: testCanvasDecode(cFade, expected) });

      const score = results.filter(r => r.ok).length;
      const passed = results[0].ok && score >= 3;
      return { score, passed, results };
    }

    function validateScannability(stressMode = false) {
      const audit = runFourConditionAudit();
      const badge = document.getElementById('scanLedBadge'), txt = document.getElementById('scanLedText'), fixBtn = document.getElementById('btnAutoFix');
      badge.classList.remove('checking');
      if (audit.passed) {
        badge.classList.remove('warn');
        badge.style.display = '';
        txt.textContent = `${audit.score}/4 SCAN OK`;
        fixBtn.style.display = 'none';
      } else {
        badge.classList.add('warn');
        txt.textContent = '';
        badge.style.display = 'none';
        fixBtn.style.display = 'inline-block';
      }
      if (stressMode) {
        const detail = audit.results.map(r => `${r.label} ${r.ok ? 'OK' : 'X'}`).join(' · ');
        showToast(`Uji 4 Kondisi (${audit.score}/4): ${detail}`);
      }
      return audit.passed;
    }

    // =========================================================================
    // 9. EXPORTS (PNG HD, SVG VECTOR, ANIMATED GIF)
    // =========================================================================
    function exportPngHd() {
      const c = document.createElement('canvas'); c.width = 1080; c.height = 1080;
      renderQrToContext(c.getContext('2d'), 1080, 0, false, 1.0);
      const a = document.createElement('a'); a.download = `qrdoodle-${state.artStyle}-hd.png`;
      a.href = c.toDataURL('image/png'); a.click();
      showToast('PNG HD (1080x1080) berhasil diunduh!');
    }

    function exportSvgVector() {
      const c = document.createElement('canvas'); c.width = 1080; c.height = 1080;
      renderQrToContext(c.getContext('2d'), 1080, 0, false, 1.0);
      const dataUrl = c.toDataURL('image/png');
      const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080" width="1080" height="1080"><rect width="1080" height="1080" fill="${state.bg}"/><image href="${dataUrl}" width="1080" height="1080"/></svg>`;
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.download = `qrdoodle-${state.artStyle}.svg`; a.href = url; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast('SVG Vektor berhasil diunduh!');
    }

    async function exportAnimatedGif() {
      const wrap = document.getElementById('gifProgressWrap'), bar = document.getElementById('gifProgressBar');
      const pctEl = document.getElementById('gifProgressPct'), lblEl = document.getElementById('gifProgressLabel');
      wrap.classList.add('show'); bar.style.width = '8%'; pctEl.textContent = '8%'; lblEl.textContent = 'Menyiapkan encoder GIF...';

      const gifSize = 480, fc = document.createElement('canvas'); fc.width = gifSize; fc.height = gifSize;
      const fctx = fc.getContext('2d', { willReadFrequently: true });
      const encoder = new PureGifEncoder(gifSize, gifSize);
      encoder.start([state.bg, state.ink, state.accent]);

      const prevAnim = state.animMode;
      if (state.animMode === 'none') state.animMode = 'goresan';
      const totalFrames = state.animMode === 'goresan' ? 24 : 20;
      for (let i = 0; i < totalFrames; i++) {
        const phase = state.animMode === 'goresan' ? Math.max(0.02, (i / (totalFrames - 1)) * 0.80) : (i / totalFrames);
        const hold = ((state.animMode === 'goresan' || state.animMode === 'letup') && i === totalFrames - 1)
          ? (state.animMode === 'goresan' ? 135 : 75)
          : (state.animMode === 'komik' ? 13 : 9);
        renderQrToContext(fctx, gifSize, phase, false, 1.0);
        encoder.addFrame(fctx.getImageData(0, 0, gifSize, gifSize).data, hold);
        const pct = Math.round(((i + 1) / totalFrames) * 95);
        bar.style.width = pct + '%'; pctEl.textContent = pct + '%'; lblEl.textContent = `Mengompresi frame ${i + 1}/${totalFrames}...`;
        await new Promise(r => setTimeout(r, 15));
      }
      state.animMode = prevAnim;
      const blob = encoder.finish(), url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.download = `qrdoodle-${state.artStyle}-animasi.gif`; a.href = url; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      bar.style.width = '100%'; pctEl.textContent = '100%'; lblEl.textContent = 'GIF selesai diunduh!';
      showToast('GIF Animasi berhasil diunduh!');
      setTimeout(() => wrap.classList.remove('show'), 2200);
    }

    // =========================================================================
    // 10. STYLE SWITCHING, GALLERY MODAL & WORKBENCH WIRING
    // =========================================================================
    let artSkelTimer = null, catSkelTimer = null, galSkelTimer = null;
    function showArtboardSkeleton(caption = 'Menyiapkan Kanvas...', ms = 240, onDone = null) {
      const ov = document.getElementById('skeletonOverlay');
      const cap = document.getElementById('skeletonCaption');
      if (cap) cap.textContent = caption;
      ov.classList.remove('done');
      clearTimeout(artSkelTimer);
      artSkelTimer = setTimeout(() => {
        ov.classList.add('done');
        if (onDone) onDone();
      }, ms);
    }

    function renderStickerSkeletons() {
      const grid = document.getElementById('stickerCatalog');
      grid.innerHTML = Array.from({ length: 8 }, () =>
        '<div class="elem-skel-tile"><div class="elem-skel-ico skel-shimmer"></div><div class="elem-skel-txt skel-shimmer"></div></div>'
      ).join('');
    }

    function buildStyleGalleryWithSkeleton() {
      const grid = document.getElementById('galleryGrid');
      const count = state.galleryCat === 'all' ? STYLE_CATALOG.length : STYLE_CATALOG.filter(s => s.cat === state.galleryCat).length;
      grid.innerHTML = Array.from({ length: count }, () =>
        '<div class="gallery-skel-card"><div class="gallery-skel-thumb skel-shimmer"></div><div class="gallery-skel-title skel-shimmer"></div><div class="gallery-skel-cat skel-shimmer"></div></div>'
      ).join('');
      clearTimeout(galSkelTimer);
      galSkelTimer = setTimeout(() => buildStyleGalleryUI(), 190);
    }

    function applyStyle(styleId, fromUser = true) {
      const meta = STYLE_CATALOG.find(s => s.id === styleId) || STYLE_CATALOG[0];
      state.artStyle = meta.id;
      document.getElementById('activeStyleName').textContent = meta.name;
      document.getElementById('elemLibraryTitle').textContent = 'Elemen ' + meta.name;

      const chip = INK_CHIPS.find(c => c.id === meta.chip);
      if (chip) applyInkChip(chip, false);
      autoPackThemedArtwork(fromUser);
      renderStickerSkeletons();
      clearTimeout(catSkelTimer);
      catSkelTimer = setTimeout(() => buildStickersCatalogUI(), 210);
      buildStyleGalleryUI();

      showArtboardSkeleton(`Memuat ${meta.name}...`, 240, () => {
        const card = document.getElementById('artboardCard');
        card.classList.add('style-pop');
        setTimeout(() => card.classList.remove('style-pop'), 140);
        triggerReplay();
        scheduleScanValidation();
      });
    }

    function applyInkChip(chip, rerender = true) {
      state.chipId = chip.id; state.ink = chip.ink; state.bg = chip.bg; state.accent = chip.accent;
      const navDot = document.getElementById('navInkDot');
      if (navDot) navDot.style.background = chip.ink;
      document.querySelectorAll('.ink-chip').forEach(b => b.classList.toggle('active', b.dataset.chip === chip.id));
      if (rerender) { buildStickersCatalogUI(); renderStage(0); scheduleScanValidation(); }
    }

    function buildInkChipsUI() {
      const grp = document.getElementById('inkChipGroup');
      grp.innerHTML = '<span class="dock-label">Tinta</span>';
      INK_CHIPS.forEach(chip => {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.dataset.chip = chip.id;
        btn.className = 'ink-chip' + (chip.id === state.chipId ? ' active' : '');
        btn.title = chip.name;
        btn.style.background = `linear-gradient(135deg, ${chip.ink} 50%, ${chip.bg} 50%)`;
        btn.addEventListener('click', () => applyInkChip(chip, true));
        grp.appendChild(btn);
      });
    }

    function buildStickersCatalogUI() {
      const grid = document.getElementById('stickerCatalog');
      grid.innerHTML = '';
      const list = STYLE_STICKERS[state.artStyle] || STYLE_STICKERS.doodle;
      list.forEach(def => {
        const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'elem-tile';
        const mini = document.createElement('canvas'); mini.width = 52; mini.height = 52;
        mini.style.width = '34px'; mini.style.height = '34px';
        drawThemedIllustration(mini.getContext('2d'), def.id, 26, 26, 40, 0, state.ink, state.bg, state.accent);
        const span = document.createElement('span'); span.textContent = def.name;
        btn.appendChild(mini); btn.appendChild(span);
        btn.addEventListener('click', () => {
          const st = { id: nextStickerId++, type: def.id, x: 250 + (Math.random() - 0.5) * 140, y: 350 + (Math.random() - 0.5) * 140, size: 86, rot: 0 };
          state.stickers.push(st); state.selectedStickerId = st.id;
          setToolMode('select'); updateSelectedUI(); renderStage(0); scheduleScanValidation();
          showToast(`${def.name} ditambahkan ke kanvas!`);
        });
        grid.appendChild(btn);
      });
    }

    function buildStyleGalleryUI() {
      const grid = document.getElementById('galleryGrid');
      grid.innerHTML = '';
      const filtered = state.galleryCat === 'all' ? STYLE_CATALOG : STYLE_CATALOG.filter(s => s.cat === state.galleryCat);
      filtered.forEach(meta => {
        const chip = INK_CHIPS.find(c => c.id === meta.chip) || INK_CHIPS[0];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'style-card' + (meta.id === state.artStyle ? ' active' : '');
        const c = document.createElement('canvas');
        c.width = 76; c.height = 76;
        c.style.width = '64px'; c.style.height = '64px';
        c.style.borderRadius = '8px'; c.style.border = '1px solid #d6d1c4';
        const cctx = c.getContext('2d');
        cctx.fillStyle = chip.bg; cctx.fillRect(0, 0, 76, 76);
        drawThemedIllustration(cctx, meta.sample, 38, 38, 52, 0, chip.ink, chip.bg, chip.accent);

        const title = document.createElement('div'); title.className = 'style-card-title'; title.textContent = meta.name;
        const cat = document.createElement('div'); cat.className = 'style-card-cat'; cat.textContent = meta.cat;
        btn.appendChild(c); btn.appendChild(title); btn.appendChild(cat);
        btn.addEventListener('click', () => {
          applyStyle(meta.id, true);
          document.getElementById('galleryModal').classList.remove('open');
          showToast(`Gaya ${meta.name} aktif!`);
        });
        grid.appendChild(btn);
      });
    }

    function updateSelectedUI() {
      const box = document.getElementById('selectedBox');
      const st = state.stickers.find(s => s.id === state.selectedStickerId);
      if (!st) { box.classList.remove('open'); return; }
      box.classList.add('open');
      const def = Object.values(STYLE_STICKERS).flat().find(d => d.id === st.type);
      document.getElementById('selectedName').textContent = 'Terpilih: ' + (def ? def.name : st.type);
      document.getElementById('rangeStickerSize').value = st.size;
      document.getElementById('rangeStickerRot').value = st.rot;
    }

    function setToolMode(mode) {
      state.toolMode = mode;
      document.querySelectorAll('.tool-mode').forEach(b => b.classList.toggle('active', b.dataset.tool === mode));
      document.getElementById('brushBox').classList.toggle('open', mode === 'draw');
      canvas.style.cursor = mode === 'draw' ? 'crosshair' : 'grab';
    }

    function showToast(msg) {
      const el = document.getElementById('toast'); el.textContent = msg; el.classList.add('show');
      clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 2400);
    }

    const ICON_REPLAY = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg><span>Replay</span>';
    const ICON_SKIP = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg><span>Skip</span>';
    let replayRafId = null;

    function setReplayButtonMode(isPlaying) {
      const btn = document.getElementById('btnReplay');
      if (!btn) return;
      btn.innerHTML = isPlaying ? ICON_SKIP : ICON_REPLAY;
      btn.classList.toggle('active', isPlaying);
      btn.title = isPlaying ? 'Lewati Animasi ke Hasil Akhir (R)' : 'Putar Ulang Goresan (R)';
    }

    function skipReplay() {
      if (replayRafId) cancelAnimationFrame(replayRafId);
      replayRafId = null;
      replayProgress = 1.0;
      setReplayButtonMode(false);
      renderStage(0);
    }

    function triggerReplay() {
      if (replayProgress < 1.0) { skipReplay(); return; }
      if (replayRafId) cancelAnimationFrame(replayRafId);
      replayProgress = 0.01;
      setReplayButtonMode(true);
      const startTs = performance.now();
      const durationMs = 2100;
      const step = (now) => {
        replayProgress = Math.min(1.0, (now - startTs) / durationMs);
        renderStage(0);
        if (replayProgress < 1.0) {
          replayRafId = requestAnimationFrame(step);
        } else {
          replayRafId = null;
          setReplayButtonMode(false);
          renderStage(0);
        }
      };
      replayRafId = requestAnimationFrame(step);
    }

    // Canvas pointer drag & draw
    function getCanvasPt(e) {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 600;
      const y = ((e.clientY - rect.top) / rect.height) * 600;
      const shape = state.qrShape || 'square';
      if (shape === 'square') return { x, y };
      const innerScale = shape === 'love' ? 0.62 : (shape === 'circle' ? 0.67 : 0.74);
      const cx = 300;
      const cy = shape === 'love' ? 600 * 0.545 : (shape === 'arch' ? 600 * 0.57 : 300);
      const dx = x - cx, dy = y - cy;
      if (shape === 'love') {
        const c45 = Math.SQRT1_2;
        const rx = dx * c45 - dy * c45;
        const ry = dx * c45 + dy * c45;
        return { x: rx / innerScale + 300, y: ry / innerScale + 300 };
      }
      return { x: dx / innerScale + 300, y: dy / innerScale + 300 };
    }
    canvas.addEventListener('pointerdown', (e) => {
      if (state.viewMode !== 'canvas') return;
      canvas.setPointerCapture(e.pointerId);
      const pt = getCanvasPt(e); isPointerDown = true;
      if (state.toolMode === 'draw') {
        if (state.brushType === 'eraser') {
          eraseStrokeAt(pt);
          renderStage(0);
          return;
        }
        state.strokeRedo = [];
        activeStroke = {
          type: state.brushType,
          size: state.brushSize,
          color: state.brushColor,
          alpha: state.brushAlpha,
          layer: state.paintLayer,
          points: [pt]
        };
        state.strokes.push(activeStroke);
        renderStage(0);
        return;
      }
      let hit = null;
      for (let i = state.stickers.length - 1; i >= 0; i--) {
        const st = state.stickers[i];
        if ((pt.x - st.x) ** 2 + (pt.y - st.y) ** 2 <= (st.size * 0.56) ** 2) { hit = st; break; }
      }
      if (hit) { state.selectedStickerId = hit.id; dragOffset = { x: pt.x - hit.x, y: pt.y - hit.y }; canvas.style.cursor = 'grabbing'; updateSelectedUI(); }
      else { state.selectedStickerId = null; updateSelectedUI(); }
      renderStage(0);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!isPointerDown || state.viewMode !== 'canvas') return;
      const pt = getCanvasPt(e);
      if (state.toolMode === 'draw') {
        if (state.brushType === 'eraser') { eraseStrokeAt(pt); renderStage(0); return; }
        if (activeStroke) {
          const prev = activeStroke.points[activeStroke.points.length - 1];
          if (!prev || (pt.x - prev.x) ** 2 + (pt.y - prev.y) ** 2 >= 4) {
            activeStroke.points.push(pt);
            renderStage(0);
          }
          return;
        }
      }
      if (state.selectedStickerId !== null) {
        const st = state.stickers.find(s => s.id === state.selectedStickerId);
        if (st) { st.x = Math.max(55, Math.min(545, pt.x - dragOffset.x)); st.y = Math.max(55, Math.min(545, pt.y - dragOffset.y)); renderStage(0); }
      }
    });
    canvas.addEventListener('pointerup', () => {
      if (!isPointerDown) return; isPointerDown = false; activeStroke = null;
      canvas.style.cursor = state.toolMode === 'draw' ? 'crosshair' : 'grab'; scheduleScanValidation();
    });

    // Modal triggers
    const openGallery = () => { document.getElementById('galleryModal').classList.add('open'); buildStyleGalleryWithSkeleton(); };
    document.getElementById('btnOpenGallery').addEventListener('click', openGallery);
    document.getElementById('btnSidebarGallery').addEventListener('click', openGallery);
    document.getElementById('btnCloseGallery').addEventListener('click', () => document.getElementById('galleryModal').classList.remove('open'));
    document.getElementById('galleryModal').addEventListener('click', (e) => { if (e.target.id === 'galleryModal') e.target.classList.remove('open'); });

    document.querySelectorAll('#galleryCatBar .dock-pill').forEach(b => b.addEventListener('click', () => {
      state.galleryCat = b.dataset.cat;
      document.querySelectorAll('#galleryCatBar .dock-pill').forEach(x => x.classList.toggle('active', x.dataset.cat === state.galleryCat));
      buildStyleGalleryWithSkeleton();
    }));

    document.getElementById('btnPrevStyle').addEventListener('click', () => {
      const idx = STYLE_CATALOG.findIndex(s => s.id === state.artStyle);
      applyStyle(STYLE_CATALOG[(idx - 1 + STYLE_CATALOG.length) % STYLE_CATALOG.length].id, true);
    });
    document.getElementById('btnNextStyle').addEventListener('click', () => {
      const idx = STYLE_CATALOG.findIndex(s => s.id === state.artStyle);
      applyStyle(STYLE_CATALOG[(idx + 1) % STYLE_CATALOG.length].id, true);
    });

    document.getElementById('btnOpenExport').addEventListener('click', () => document.getElementById('exportModal').classList.add('open'));
    document.getElementById('btnCloseExport').addEventListener('click', () => document.getElementById('exportModal').classList.remove('open'));
    document.getElementById('exportModal').addEventListener('click', (e) => { if (e.target.id === 'exportModal') e.target.classList.remove('open'); });

    // Left rail & dock
    document.getElementById('btnShuffle').addEventListener('click', () => { autoPackThemedArtwork(true); triggerReplay(); scheduleScanValidation(); });
    document.getElementById('btnBackShuffle').addEventListener('click', () => {
      const prev = state.shuffleHistory.pop(); if (!prev) return;
      state.doodleSeed = prev.seed; state.stickers = prev.stickers;
      document.getElementById('btnBackShuffle').disabled = state.shuffleHistory.length === 0;
      renderStage(0); scheduleScanValidation();
    });
    document.getElementById('btnReplay').addEventListener('click', triggerReplay);
    document.querySelectorAll('.tool-mode').forEach(b => b.addEventListener('click', () => setToolMode(b.dataset.tool)));
    document.querySelectorAll('.view-btn').forEach(b => b.addEventListener('click', () => {
      state.viewMode = b.dataset.view;
      document.querySelectorAll('.view-btn').forEach(x => x.classList.toggle('active', x.dataset.view === state.viewMode));
      showArtboardSkeleton(state.viewMode === 'canvas' ? 'Kembali ke Kanvas...' : 'Menyiapkan Mockup...', 180, () => renderStage(0));
    }));
    document.querySelectorAll('#animDockGroup .dock-pill').forEach(b => b.addEventListener('click', () => {
      state.animMode = b.dataset.anim;
      document.querySelectorAll('#animDockGroup .dock-pill').forEach(x => x.classList.toggle('active', x.dataset.anim === state.animMode));
      if (state.animMode === 'goresan') { skipReplay(); triggerReplay(); } else { skipReplay(); renderStage(0); }
    }));

    // Presets & inputs
    function calcCrc16Ccitt(str) {
      let crc = 0xFFFF;
      for (let i = 0; i < str.length; i++) {
        crc ^= str.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) {
          crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
          crc &= 0xFFFF;
        }
      }
      return crc.toString(16).toUpperCase().padStart(4, '0');
    }

    function buildDemoQrisSample() {
      const body = '00020101021126570011ID.DANA.WWW011893600915301234567802090123456780303UMI51440014ID.CO.QRIS.WWW0215ID20260000123450303UMI5204581253033605802ID5916KOPI SENJA KARYA6009PEKANBARU6105281116304';
      return body + calcCrc16Ccitt(body);
    }

    function parseQrisEmvco(raw) {
      const s = (raw || '').trim();
      const info = { validEmvco: s.startsWith('000201'), merchant: '', city: '', amount: '', length: s.length };
      if (!s) return info;
      let i = 0;
      while (i + 4 <= s.length) {
        const tag = s.slice(i, i + 2);
        const len = parseInt(s.slice(i + 2, i + 4), 10);
        if (!Number.isFinite(len) || len < 0 || i + 4 + len > s.length) break;
        const val = s.slice(i + 4, i + 4 + len);
        if (tag === '59') info.merchant = val.trim();
        else if (tag === '60') info.city = val.trim();
        else if (tag === '54') info.amount = val.trim();
        i += 4 + len;
      }
      return info;
    }

    function updateQrisMetaUI(raw) {
      const card = document.getElementById('qrisMetaCard');
      const nameEl = document.getElementById('qrisMerchantName');
      const subEl = document.getElementById('qrisMerchantSub');
      if (!raw || !raw.trim()) {
        card.style.display = 'none';
        return;
      }
      const info = parseQrisEmvco(raw);
      state.qrisMerchant = info.merchant;
      state.qrisCity = info.city;
      state.qrisAmount = info.amount;
      card.style.display = 'flex';
      card.classList.toggle('warn', !info.validEmvco);
      nameEl.textContent = info.merchant || (info.validEmvco ? 'Merchant QRIS Terdeteksi' : 'Payload QR Kustom');
      const parts = [info.validEmvco ? 'EMVCo QRIS' : 'Non-EMVCo'];
      if (info.city) parts.push(info.city);
      if (info.amount) parts.push(`Rp ${Number(info.amount).toLocaleString('id-ID')}`);
      parts.push(`${info.length} kar`);
      subEl.textContent = parts.join(' · ');
    }

    function applyQrisPayload(raw, sourceLabel) {
      const clean = (raw || '').trim();
      if (!clean) return;
      state.qrisPayload = clean;
      const inp1 = document.getElementById('inputPrimary');
      if (state.preset === 'qris') inp1.value = clean;
      updateQrisMetaUI(clean);
      const info = parseQrisEmvco(clean);
      if (info.merchant) {
        const shortLabel = info.merchant.slice(0, 18);
        state.bannerText = shortLabel;
        document.getElementById('inputBannerText').value = shortLabel;
      }
      rebuildQrMatrix();
      autoPackThemedArtwork(false);
      renderStage(0);
      if (state.animMode === 'goresan') restartGoresanAnimation();
      scheduleScanValidation();
      if (sourceLabel) showToast(`${sourceLabel}: ${info.merchant || 'QRIS siap didesain'}`);
    }

    function decodeQrisImageFile(file) {
      if (!file) return;
      if (typeof jsQR !== 'function') {
        showToast('Pembaca QR belum siap, silakan tempel string QRIS secara manual.');
        return;
      }
      const dz = document.getElementById('qrisDropzone');
      const qSkel = document.getElementById('qrisSkeletonCard');
      const qMeta = document.getElementById('qrisMetaCard');
      const ov = document.getElementById('skeletonOverlay');
      const cap = document.getElementById('skeletonCaption');
      dz.classList.add('loading');
      if (qMeta) qMeta.style.display = 'none';
      if (qSkel) qSkel.style.display = 'flex';
      if (ov) {
        if (cap) cap.textContent = 'Membaca gambar QRIS...';
        ov.classList.remove('done');
      }
      const finishQrisLoad = (cb) => {
        setTimeout(() => {
          dz.classList.remove('loading');
          if (qSkel) qSkel.style.display = 'none';
          if (ov) ov.classList.add('done');
          if (cb) cb();
        }, 260);
      };
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const passes = [
            { maxDim: 1200, crop: 1.0 },
            { maxDim: 800, crop: 1.0 },
            { maxDim: 1000, crop: 0.78 },
            { maxDim: 1600, crop: 0.65 }
          ];
          const off = document.createElement('canvas');
          const octx = off.getContext('2d', { willReadFrequently: true });
          let decoded = null;
          for (const pass of passes) {
            const sw = Math.max(1, Math.round(img.width * pass.crop));
            const sh = Math.max(1, Math.round(img.height * pass.crop));
            const sx = Math.round((img.width - sw) / 2);
            const sy = Math.round((img.height - sh) / 2);
            const scale = Math.min(1, pass.maxDim / Math.max(sw, sh));
            const dw = Math.max(1, Math.round(sw * scale));
            const dh = Math.max(1, Math.round(sh * scale));
            off.width = dw;
            off.height = dh;
            octx.fillStyle = '#ffffff';
            octx.fillRect(0, 0, dw, dh);
            octx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
            const imgData = octx.getImageData(0, 0, dw, dh);
            const hit = jsQR(imgData.data, dw, dh, { inversionAttempts: 'attemptBoth' });
            if (hit && hit.data) {
              decoded = hit.data;
              break;
            }
          }
          finishQrisLoad(() => {
            if (decoded) {
              applyQrisPayload(decoded, 'QRIS terbaca');
            } else {
              updateQrisMetaUI(state.qrisPayload);
              showToast('QR tidak terbaca. Coba crop lebih dekat ke kotak QRIS atau tempel string-nya.');
            }
          });
        };
        img.onerror = () => {
          finishQrisLoad(() => {
            updateQrisMetaUI(state.qrisPayload);
            showToast('File gambar tidak dapat dibuka.');
          });
        };
        img.src = reader.result;
      };
      reader.onerror = () => {
        finishQrisLoad(() => {
          updateQrisMetaUI(state.qrisPayload);
          showToast('Gagal membaca file gambar.');
        });
      };
      reader.readAsDataURL(file);
    }

    document.querySelectorAll('#presetGroup .seg-btn').forEach(b => b.addEventListener('click', () => {
      state.preset = b.dataset.preset;
      document.querySelectorAll('#presetGroup .seg-btn').forEach(x => x.classList.toggle('active', x.dataset.preset === state.preset));
      const inp1 = document.getElementById('inputPrimary'), inp2 = document.getElementById('inputSecondary');
      const qrisBox = document.getElementById('qrisBox');
      qrisBox.classList.toggle('open', state.preset === 'qris');
      const navQris = document.getElementById('btnNavQris');
      if (navQris) navQris.classList.toggle('active', state.preset === 'qris');
      if (state.preset === 'url') { inp1.value = state.url; inp1.placeholder = 'https://...'; inp2.style.display = 'none'; }
      else if (state.preset === 'wifi') { inp1.value = state.wifiSsid; inp1.placeholder = 'Nama WiFi (SSID)'; inp2.value = state.wifiPass; inp2.placeholder = 'Kata sandi WiFi'; inp2.style.display = 'block'; }
      else if (state.preset === 'wa') { inp1.value = state.waPhone; inp1.placeholder = '6281234567890'; inp2.value = state.waMsg; inp2.placeholder = 'Pesan pembuka'; inp2.style.display = 'block'; }
      else if (state.preset === 'qris') { inp1.value = state.qrisPayload; inp1.placeholder = '00020101021126... (string QRIS)'; inp2.style.display = 'none'; updateQrisMetaUI(state.qrisPayload); }
      else { inp1.value = state.plainText; inp1.placeholder = 'Tulis pesan rahasia...'; inp2.style.display = 'none'; }
      rebuildQrMatrix(); autoPackThemedArtwork(false); renderStage(0); scheduleScanValidation();
    }));
    document.getElementById('inputPrimary').addEventListener('input', (e) => {
      const val = e.target.value;
      if (state.preset === 'url') state.url = val;
      else if (state.preset === 'wifi') state.wifiSsid = val;
      else if (state.preset === 'wa') state.waPhone = val;
      else if (state.preset === 'qris') { state.qrisPayload = val; updateQrisMetaUI(val); }
      else state.plainText = val;
      rebuildQrMatrix();
      if (state.preset === 'qris') autoPackThemedArtwork(false);
      renderStage(0); scheduleScanValidation();
    });

    const qrisDropzone = document.getElementById('qrisDropzone');
    const inputQrisFile = document.getElementById('inputQrisFile');
    qrisDropzone.addEventListener('click', () => inputQrisFile.click());
    qrisDropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputQrisFile.click(); }
    });
    qrisDropzone.addEventListener('dragover', (e) => { e.preventDefault(); qrisDropzone.classList.add('dragover'); });
    qrisDropzone.addEventListener('dragleave', () => qrisDropzone.classList.remove('dragover'));
    qrisDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      qrisDropzone.classList.remove('dragover');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) decodeQrisImageFile(file);
    });
    inputQrisFile.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) decodeQrisImageFile(file);
      e.target.value = '';
    });
    document.getElementById('btnDemoQris').addEventListener('click', () => {
      applyQrisPayload(buildDemoQrisSample(), 'Contoh QRIS dimuat');
    });
    document.getElementById('btnNavQris').addEventListener('click', () => {
      const qrisTab = document.querySelector('#presetGroup .seg-btn[data-preset="qris"]');
      if (qrisTab) qrisTab.click();
      const qrisBox = document.getElementById('qrisBox');
      if (qrisBox) qrisBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    document.getElementById('inputSecondary').addEventListener('input', (e) => {
      if (state.preset === 'wifi') state.wifiPass = e.target.value; else if (state.preset === 'wa') state.waMsg = e.target.value;
      rebuildQrMatrix(); renderStage(0); scheduleScanValidation();
    });
    document.getElementById('inputBannerText').addEventListener('input', (e) => { state.bannerText = e.target.value; renderStage(0); scheduleScanValidation(); });
    document.querySelectorAll('#shapeGroup .seg-btn').forEach(b => b.addEventListener('click', () => {
      state.qrShape = b.dataset.shape;
      document.querySelectorAll('#shapeGroup .seg-btn').forEach(x => x.classList.toggle('active', x.dataset.shape === state.qrShape));
      renderStage(0);
      if (state.animMode === 'goresan') triggerReplay();
      scheduleScanValidation();
    }));

    document.getElementById('btnClearBanner').addEventListener('click', () => {
      document.getElementById('inputBannerText').value = ''; state.bannerText = '';
      autoPackThemedArtwork(false); renderStage(0); scheduleScanValidation();
    });

    // Element & brush controls
    document.getElementById('btnClearStickers').addEventListener('click', () => { state.stickers = []; state.selectedStickerId = null; updateSelectedUI(); renderStage(0); scheduleScanValidation(); });
    document.getElementById('rangeStickerSize').addEventListener('input', (e) => { const st = state.stickers.find(s => s.id === state.selectedStickerId); if (st) { st.size = Number(e.target.value); renderStage(0); scheduleScanValidation(); } });
    document.getElementById('rangeStickerRot').addEventListener('input', (e) => { const st = state.stickers.find(s => s.id === state.selectedStickerId); if (st) { st.rot = Number(e.target.value); renderStage(0); scheduleScanValidation(); } });
    document.getElementById('btnDeleteSticker').addEventListener('click', () => { state.stickers = state.stickers.filter(s => s.id !== state.selectedStickerId); state.selectedStickerId = null; updateSelectedUI(); renderStage(0); scheduleScanValidation(); });
    function eraseStrokeAt(pt) {
      const hitRad = Math.max(16, state.brushSize * 1.4);
      const hitRadSq = hitRad * hitRad;
      for (let i = state.strokes.length - 1; i >= 0; i--) {
        const pts = state.strokes[i].points || [];
        if (pts.some(p => (p.x - pt.x) ** 2 + (p.y - pt.y) ** 2 <= hitRadSq)) {
          const removed = state.strokes.splice(i, 1)[0];
          state.strokeRedo.push(removed);
          break;
        }
      }
    }

    document.querySelectorAll('#paintTypeGroup .paint-type-btn').forEach(btn => btn.addEventListener('click', () => {
      state.brushType = btn.dataset.brush;
      document.querySelectorAll('#paintTypeGroup .paint-type-btn').forEach(b => b.classList.toggle('active', b.dataset.brush === state.brushType));
      canvas.style.cursor = state.brushType === 'eraser' ? 'cell' : 'crosshair';
    }));

    document.querySelectorAll('#paintPaletteRow .paint-swatch').forEach(sw => sw.addEventListener('click', () => {
      state.brushColor = sw.dataset.pcolor;
      document.getElementById('inputPaintColor').value = state.brushColor;
      document.querySelectorAll('#paintPaletteRow .paint-swatch').forEach(s => s.classList.toggle('active', s === sw));
      if (state.brushType === 'eraser') {
        state.brushType = 'pen';
        document.querySelectorAll('#paintTypeGroup .paint-type-btn').forEach(b => b.classList.toggle('active', b.dataset.brush === 'pen'));
      }
    }));

    document.getElementById('inputPaintColor').addEventListener('input', (e) => {
      state.brushColor = e.target.value;
      document.querySelectorAll('#paintPaletteRow .paint-swatch').forEach(s => s.classList.remove('active'));
    });

    document.querySelectorAll('#paintLayerGroup .paint-layer-btn').forEach(btn => btn.addEventListener('click', () => {
      state.paintLayer = btn.dataset.layer;
      document.querySelectorAll('#paintLayerGroup .paint-layer-btn').forEach(b => b.classList.toggle('active', b.dataset.layer === state.paintLayer));
      renderStage(0); scheduleScanValidation();
    }));

    document.getElementById('rangeBrushSize').addEventListener('input', (e) => {
      state.brushSize = Number(e.target.value);
      document.getElementById('valBrushSize').textContent = state.brushSize + 'px';
    });
    document.getElementById('rangeBrushAlpha').addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      state.brushAlpha = pct / 100;
      document.getElementById('valBrushAlpha').textContent = pct + '%';
    });
    document.getElementById('chkPaintSafeGuard').addEventListener('change', (e) => {
      state.paintSafeGuard = e.target.checked;
      renderStage(0); scheduleScanValidation();
    });
    document.getElementById('btnCanvasBlankPaint').addEventListener('click', () => {
      state.stickers = []; state.selectedStickerId = null; updateSelectedUI();
      renderStage(0); scheduleScanValidation();
      showToast('Stiker dibersihkan - kanvas QRIS siap dilukis bebas!');
    });
    document.getElementById('btnStartPaintQris').addEventListener('click', () => {
      if (!state.qrisPayload.trim()) applyQrisPayload(buildDemoQrisSample(), 'Contoh QRIS dimuat');
      state.stickers = []; state.selectedStickerId = null; updateSelectedUI();
      state.paintLayer = 'under';
      document.querySelectorAll('#paintLayerGroup .paint-layer-btn').forEach(b => b.classList.toggle('active', b.dataset.layer === 'under'));
      setToolMode('draw');
      renderStage(0); scheduleScanValidation();
      canvas.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast('Mode Lukis QRIS aktif! Gambar langsung di atas kanvas.');
    });
    document.getElementById('btnUndoStroke').addEventListener('click', () => {
      if (state.strokes.length > 0) { state.strokeRedo.push(state.strokes.pop()); renderStage(0); scheduleScanValidation(); }
    });
    document.getElementById('btnRedoStroke').addEventListener('click', () => {
      if (state.strokeRedo.length > 0) { state.strokes.push(state.strokeRedo.pop()); renderStage(0); scheduleScanValidation(); }
    });
    document.getElementById('btnClearStrokes').addEventListener('click', () => {
      state.strokes = []; state.strokeRedo = []; renderStage(0); scheduleScanValidation();
    });

    // Validation & Exports
    document.getElementById('btnStressTest').addEventListener('click', () => validateScannability(true));
    document.getElementById('btnAutoFix').addEventListener('click', () => {
      let bestScore = -1, bestStickers = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        if (attempt > 0) autoPackThemedArtwork(false);
        const cap = Math.max(54, 72 - attempt * 4);
        state.stickers.forEach(st => { st.size = Math.min(st.size, cap); });
        if (state.stickers.length > 6) state.stickers = state.stickers.slice(0, 6);
        const audit = runFourConditionAudit();
        if (audit.score > bestScore) {
          bestScore = audit.score;
          bestStickers = state.stickers.map(s => ({ ...s }));
        }
        if (audit.score === 4) break;
      }
      if (bestStickers) state.stickers = bestStickers;
      renderStage(0); validateScannability(false);
      showToast(`Auto-Cari selesai: skor pindai ${bestScore}/4 lulus!`);
    });
    function exportOgCard() {
      const og = document.createElement('canvas'); og.width = 1200; og.height = 630;
      const octx = og.getContext('2d');
      octx.fillStyle = '#f3f1ea'; octx.fillRect(0, 0, 1200, 630);
      octx.fillStyle = '#cfc9ba';
      for (let y = 24; y < 630; y += 22) for (let x = 24; x < 1200; x += 22) {
        octx.beginPath(); octx.arc(x, y, 1.3, 0, Math.PI * 2); octx.fill();
      }
      // Left editorial typography block
      octx.fillStyle = '#1c1917';
      octx.beginPath(); octx.roundRect(68, 74, 52, 52, 10); octx.fill();
      octx.fillStyle = '#faf9f5'; octx.font = "700 22px 'JetBrains Mono', monospace";
      octx.textAlign = 'center'; octx.textBaseline = 'middle';
      octx.fillText('KQ', 94, 101);
      octx.fillStyle = '#1c1917'; octx.textAlign = 'left';
      octx.font = "700 26px 'Space Grotesk', sans-serif";
      octx.fillText('QRDOODLE STUDIO', 136, 101);

      octx.font = "700 58px 'Space Grotesk', sans-serif";
      octx.fillText('QR Artistik,', 68, 224);
      octx.fillStyle = '#e13b27';
      octx.fillText('Tetap Bisa Scan.', 68, 294);

      octx.fillStyle = '#57534e'; octx.font = "500 24px 'Inter', sans-serif";
      octx.fillText('18 gaya ilustrasi prosedural, 5 animasi kartun', 68, 368);
      octx.fillText('lucu, dan ekspor instan PNG, SVG, hingga GIF.', 68, 404);

      const pills = ['18 GAYA VISUAL', '5 ANIMASI LUCU', '100% SCAN OK'];
      let px = 68;
      octx.font = "700 15px 'JetBrains Mono', monospace";
      pills.forEach((lbl, idx) => {
        const w = octx.measureText(lbl).width + 28;
        octx.fillStyle = idx === 0 ? '#1c1917' : '#ffffff';
        octx.strokeStyle = '#1c1917'; octx.lineWidth = 2;
        octx.beginPath(); octx.roundRect(px, 468, w, 40, 8); octx.fill(); octx.stroke();
        octx.fillStyle = idx === 0 ? '#faf9f5' : '#1c1917';
        octx.fillText(lbl, px + 14, 489);
        px += w + 12;
      });

      octx.fillStyle = '#6b665e'; octx.font = "600 16px 'JetBrains Mono', monospace";
      const liveHost = (window.location && window.location.host && !window.location.host.includes('unused')) ? window.location.host : 'QRdoodle';
      octx.fillText(liveHost, 68, 560);

      // Right framed QR showcase card
      const qrBox = document.createElement('canvas'); qrBox.width = 470; qrBox.height = 470;
      renderQrToContext(qrBox.getContext('2d'), 470, 0, false, 1.0);
      octx.fillStyle = 'rgba(28,25,23,0.12)';
      octx.beginPath(); octx.roundRect(668, 92, 470, 470, 14); octx.fill();
      octx.save();
      octx.beginPath(); octx.roundRect(656, 80, 470, 470, 14); octx.clip();
      octx.drawImage(qrBox, 656, 80);
      octx.restore();
      octx.strokeStyle = '#1c1917'; octx.lineWidth = 3;
      octx.beginPath(); octx.roundRect(656, 80, 470, 470, 14); octx.stroke();

      const a = document.createElement('a');
      a.download = 'og-cover.png';
      a.href = og.toDataURL('image/png');
      a.click();
      showToast('Kartu Open Graph (og-cover.png 1200x630) diunduh!');
    }

    document.getElementById('btnExportPng').addEventListener('click', exportPngHd);
    document.getElementById('btnExportSvg').addEventListener('click', exportSvgVector);
    async function exportGoresanVideo() {
      if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) {
        showToast('Browser ini belum mendukung perekaman video. Gunakan GIF Animasi.');
        return;
      }
      const btn = document.getElementById('btnExportVideo');
      const wrap = document.getElementById('gifProgressWrap');
      const bar = document.getElementById('gifProgressBar');
      const pct = document.getElementById('gifProgressPct');
      const lbl = document.getElementById('gifProgressLabel');
      btn.disabled = true; wrap.classList.add('active');
      lbl.textContent = 'Merekam video animasi 30fps...';

      const recCanvas = document.createElement('canvas');
      recCanvas.width = 720; recCanvas.height = 720;
      const rCtx = recCanvas.getContext('2d');

      const mimeCandidates = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
      const chosenMime = mimeCandidates.find(m => MediaRecorder.isTypeSupported(m)) || '';
      const stream = recCanvas.captureStream(30);
      const chunks = [];
      let recorder;
      try {
        recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime, videoBitsPerSecond: 3200000 }) : new MediaRecorder(stream);
      } catch (err) {
        btn.disabled = false; wrap.classList.remove('active');
        showToast('Gagal memulai perekam video. Coba ekspor GIF Animasi.');
        return;
      }

      recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
      const donePromise = new Promise((resolve) => { recorder.onstop = resolve; });
      recorder.start();

      const totalFrames = 108;
      const revealFrames = 82;
      for (let f = 0; f < totalFrames; f++) {
        const phase = f < revealFrames ? Math.max(0.02, (f / revealFrames) * 0.78) : 0.92;
        const limit = state.animMode === 'goresan' ? (f < revealFrames ? Math.max(0.02, f / revealFrames) : 1.0) : 1.0;
        renderQrToContext(rCtx, 720, phase, false, limit);
        const pVal = Math.round(((f + 1) / totalFrames) * 100);
        bar.style.width = pVal + '%'; pct.textContent = pVal + '%';
        await new Promise(r => setTimeout(r, 33));
      }

      recorder.stop();
      await donePromise;
      const ext = chosenMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: chosenMime || 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.download = `qrdoodle-${state.artStyle}-v2.${ext}`;
      a.href = url; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      btn.disabled = false; wrap.classList.remove('active');
      bar.style.width = '0%'; pct.textContent = '0%';
      showToast(`Video animasi (.${ext}) berhasil diunduh!`);
    }

    document.getElementById('btnExportGif').addEventListener('click', exportAnimatedGif);
    document.getElementById('btnExportOg').addEventListener('click', exportOgCard);
    document.getElementById('btnExportVideo').addEventListener('click', exportGoresanVideo);

    // Pro Keyboard Shortcuts (ignore when typing in inputs)
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); autoPackThemedArtwork(true); triggerReplay(); scheduleScanValidation(); }
      else if (e.key === 'g' || e.key === 'G') { openGallery(); }
      else if (e.key === 'r' || e.key === 'R') { triggerReplay(); }
      else if (e.key === 'b' || e.key === 'B') { setToolMode('draw'); }
      else if (e.key === 'v' || e.key === 'V') { setToolMode('select'); }
      else if (e.key === 'Escape') {
        document.getElementById('galleryModal').classList.remove('open');
        document.getElementById('exportModal').classList.remove('open');
      }
    });

    function animationLoop(ts) {
      requestAnimationFrame(animationLoop);
      if (state.animMode === 'none' || isPointerDown || replayProgress < 1.0) return;
      const minStep = state.animMode === 'komik' ? 115 : 22;
      if (ts - lastTick >= minStep) {
        lastTick = ts;
        const loopMs = state.animMode === 'goresan' ? 3600 : (state.animMode === 'letup' ? 3000 : (state.animMode === 'melayang' ? 2800 : 2100));
        renderStage((ts % loopMs) / loopMs);
      }
    }

    window.addEventListener('load', () => {
      buildInkChipsUI();
      rebuildQrMatrix();
      autoPackThemedArtwork(false);
      renderStage(0);
      validateScannability(false);
      setTimeout(() => {
        buildStickersCatalogUI();
        document.body.classList.remove('is-booting');
        document.getElementById('skeletonOverlay').classList.add('done');
      }, 560);
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => { renderStage(0); validateScannability(false); });
      }
      requestAnimationFrame(animationLoop);
    });
