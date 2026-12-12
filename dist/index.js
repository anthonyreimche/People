//#region src/rt.ts
var e, t;
function n(n) {
	t = n, e = n.react;
}
//#endregion
//#region src/cluster.ts
var r = .363;
function i(e, t) {
	let n = 0;
	for (let r = 0; r < e.length; r++) n += e[r] * t[r];
	return n;
}
function a(e) {
	return {
		faces: [e],
		sum: Float32Array.from(e.embedding),
		norm: 1
	};
}
function o(e) {
	if (e.length === 0) return null;
	let t = new Float32Array(e[0].embedding.length);
	for (let n of e) for (let e = 0; e < t.length; e++) t[e] += n.embedding[e];
	return {
		faces: [...e],
		sum: t,
		norm: Math.sqrt(i(t, t))
	};
}
function s(e, t) {
	return t.faces.length === 0 ? 0 : i(e, t.sum) / t.faces.length;
}
function c(e, t) {
	return e.faces.length === 0 || t.faces.length === 0 ? 0 : i(e.sum, t.sum) / (e.faces.length * t.faces.length);
}
function l(e, t) {
	let n = [];
	for (let r of e) {
		if (!r.faces.some((e) => t.has(u(e)))) {
			n.push(r);
			continue;
		}
		let e = o(r.faces.filter((e) => !t.has(u(e))));
		e && n.push(e);
	}
	return n;
}
var u = (e) => `${e.photoId}:${e.index}`;
function d(e, t) {
	e.faces.push(...t.faces);
	for (let n = 0; n < e.sum.length; n++) e.sum[n] += t.sum[n];
	e.norm = Math.sqrt(i(e.sum, e.sum));
}
var f = {
	budgetMs: 20,
	now: () => performance.now(),
	yieldNow: () => new Promise((e) => setTimeout(e, 0))
};
function p(e) {
	let t = e.now();
	return async () => {
		e.now() - t < e.budgetMs || (await e.yieldNow(), t = e.now());
	};
}
async function m(e, t, n, r = f) {
	let o = p(r), c = /* @__PURE__ */ new Set();
	for (let r of t) {
		let t = null, l = n;
		for (let n of e) {
			let e = s(r.embedding, n);
			e >= l && (t = n, l = e);
		}
		if (t) {
			t.faces.push(r);
			for (let e = 0; e < t.sum.length; e++) t.sum[e] += r.embedding[e];
			t.norm = Math.sqrt(i(t.sum, t.sum)), c.add(t);
		} else {
			let t = a(r);
			e.push(t), c.add(t);
		}
		await o();
	}
	return h(e, c, n, o);
}
async function h(e, t, n, r) {
	let i = !0;
	for (; i;) {
		i = !1;
		for (let a of [...t]) {
			if (!e.includes(a)) {
				t.delete(a);
				continue;
			}
			let o = null, s = n;
			for (let t of e) {
				if (t === a) continue;
				let e = c(a, t);
				e >= s && (o = t, s = e);
			}
			if (o) {
				let n = e.indexOf(a) < e.indexOf(o) ? a : o, r = n === a ? o : a;
				d(n, r), e.splice(e.indexOf(r), 1), t.delete(r), t.add(n), i = !0;
			}
			await r();
		}
	}
	return e;
}
function g(e, t, n = f) {
	return m([], e, t, n);
}
//#endregion
//#region src/faces/pipeline.ts
var _ = {
	minScore: .8,
	minFacePx: 32,
	edges: [1600, 640],
	maxFaces: 64
}, v = "https://github.com/opencv/opencv_zoo/raw/48b10fa505aeb51fbd127fc60a5c660040e823b7/models", y = {
	name: "face_detection_yunet_2026may.onnx",
	url: `${v}/face_detection_yunet/face_detection_yunet_2026may.onnx`,
	sha256: "ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0",
	bytes: 229738
}, b = {
	name: "face_recognition_sface_2021dec_int8.onnx",
	url: `${v}/face_recognition_sface/face_recognition_sface_2021dec_int8.onnx`,
	sha256: "2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a",
	bytes: 9896933
}, ee = "yunet-2026may+sface-2021dec-int8";
function te(e) {
	return {
		detector: e.cachedFile(y),
		recognizer: e.cachedFile(b)
	};
}
async function x(e) {
	return (await Promise.all([e.detector.status(), e.recognizer.status()])).every((e) => e === "ready");
}
async function ne(e, t, n) {
	let r = (y.bytes ?? 0) + (b.bytes ?? 0), i = 0;
	for (let [a, o] of [[e.detector, y], [e.recognizer, b]]) {
		if (await a.status() === "ready") {
			i += o.bytes ?? 0, t(r ? i / r : 0);
			continue;
		}
		let e = i;
		await a.download({
			...n ? { signal: n } : {},
			onProgress: (n) => t(r ? Math.min(1, (e + n) / r) : 0)
		}), i += o.bytes ?? 0;
	}
	t(1);
}
//#endregion
//#region src/data/photo-faces.ts
var S = "faces", C = [
	80,
	80,
	76,
	50
], re = 14;
function w(e) {
	let t = new TextEncoder().encode(e.model), n = new TextEncoder().encode(e.epoch), r = 6 + t.length + 2 + n.length + 12;
	for (let t of e.faces) r += 68 + t.picture.length + 512;
	let i = new Uint8Array(r), a = new DataView(i.buffer), o = 0;
	for (let e of C) i[o++] = e;
	a.setUint16(o, t.length, !0), o += 2, i.set(t, o), o += t.length, a.setUint16(o, n.length, !0), o += 2, i.set(n, o), o += n.length, a.setUint32(o, e.width, !0), a.setUint32(o + 4, e.height, !0), a.setUint32(o + 8, e.faces.length, !0), o += 12;
	for (let t of e.faces) {
		for (let e of [...t.box, ...t.landmarks]) a.setFloat32(o, e, !0), o += 4;
		a.setFloat32(o, t.score, !0), a.setUint32(o + 4, t.person, !0), a.setUint32(o + 8, t.picture.length, !0), o += 12, i.set(t.picture, o), o += t.picture.length;
		for (let e = 0; e < 128; e++) a.setFloat32(o, t.embedding[e], !0), o += 4;
	}
	return i;
}
function T(e) {
	if (!e || e.length < 20 || C.some((t, n) => e[n] !== t)) return null;
	let t = new DataView(e.buffer, e.byteOffset, e.byteLength), n = t.getUint16(4, !0), r = 6;
	if (e.length < r + n + 14) return null;
	let i = new TextDecoder().decode(e.subarray(r, r + n));
	r += n;
	let a = t.getUint16(r, !0);
	if (r += 2, e.length < r + a + 12) return null;
	let o = new TextDecoder().decode(e.subarray(r, r + a));
	r += a;
	let s = t.getUint32(r, !0), c = t.getUint32(r + 4, !0), l = t.getUint32(r + 8, !0);
	r += 12;
	let u = [];
	for (let n = 0; n < l; n++) {
		if (e.length < r + 56 + 12) return null;
		let n = [];
		for (let e = 0; e < re; e++) n.push(t.getFloat32(r + e * 4, !0));
		r += 56;
		let i = t.getFloat32(r, !0), a = t.getUint32(r + 4, !0), o = t.getUint32(r + 8, !0);
		if (r += 12, e.length < r + o + 512) return null;
		let s = e.slice(r, r + o);
		r += o;
		let c = /* @__PURE__ */ new Float32Array(128);
		for (let e = 0; e < 128; e++) c[e] = t.getFloat32(r + e * 4, !0);
		if (r += 512, !Number.isFinite(i) || n.some((e) => !Number.isFinite(e)) || c.some((e) => !Number.isFinite(e))) return null;
		u.push({
			box: [
				n[0],
				n[1],
				n[2],
				n[3]
			],
			landmarks: n.slice(4),
			score: i,
			person: a,
			picture: s,
			embedding: c
		});
	}
	return {
		model: i,
		epoch: o,
		width: s,
		height: c,
		faces: u
	};
}
//#endregion
//#region src/prefs.ts
var E = {
	threshold: r,
	keywordForm: "plain",
	scanOnImport: !1,
	badge: !1,
	autoTag: !0,
	minPhotos: 2,
	minScore: .8
}, D = "People", O = [
	{
		key: "threshold",
		label: "Same-person threshold",
		hint: "How alike two faces must look to be grouped. Lower groups more, and mixes people up more.",
		type: "number",
		default: E.threshold,
		min: .2,
		max: .7,
		step: .01
	},
	{
		key: "minScore",
		label: "Face confidence",
		hint: "How sure the finder must be that it is a face. Applies to photos scanned from now on.",
		type: "number",
		default: E.minScore,
		min: .5,
		max: .95,
		step: .01
	},
	{
		key: "keywordForm",
		label: "Keyword for a name",
		hint: "Hierarchical Keywording reads the plain name and files it in its own tree. Choose People|Name for tools that read the | as a path.",
		type: "select",
		default: E.keywordForm,
		options: [{
			value: "plain",
			label: "Name"
		}, {
			value: "hierarchical",
			label: `${D}|Name`
		}]
	},
	{
		key: "autoTag",
		label: "Keyword new faces that match a named person",
		type: "boolean",
		default: E.autoTag
	},
	{
		key: "scanOnImport",
		label: "Scan photos as they are imported",
		type: "boolean",
		default: E.scanOnImport
	},
	{
		key: "badge",
		label: "Mark photos with unnamed faces in the grid",
		type: "boolean",
		default: E.badge
	},
	{
		key: "minPhotos",
		label: "Show unnamed people in at least this many photos",
		type: "number",
		default: E.minPhotos,
		min: 1,
		max: 20,
		step: 1
	}
];
function k(e) {
	let t = E, n = (n, r, i) => {
		let a = e(n, t[n]);
		return typeof a == "number" && Number.isFinite(a) ? Math.min(i, Math.max(r, a)) : t[n];
	}, r = e("keywordForm", t.keywordForm);
	return {
		threshold: n("threshold", .2, .7),
		minScore: n("minScore", .5, .95),
		keywordForm: r === "hierarchical" ? "hierarchical" : "plain",
		autoTag: e("autoTag", t.autoTag) !== !1,
		scanOnImport: e("scanOnImport", t.scanOnImport) === !0,
		badge: e("badge", t.badge) === !0,
		minPhotos: Math.round(n("minPhotos", 1, 20))
	};
}
function A(e, t) {
	let n = e.trim().replace(/\s*\|\s*/g, " ");
	return t === "plain" ? n : `${D}|${n}`;
}
//#endregion
//#region src/table.ts
var ie = {
	next: 1,
	epoch: "",
	written: {},
	people: []
}, j = () => crypto.randomUUID(), M = "people";
function N(e) {
	if (typeof e != "object" || !e) return {
		...ie,
		people: []
	};
	let { next: t, people: n, epoch: r, written: i } = e, a = [];
	if (Array.isArray(n)) for (let e of n) {
		if (typeof e != "object" || !e) continue;
		let { id: t, name: n, ignored: r, form: i } = e;
		typeof t != "number" || !Number.isInteger(t) || t < 1 || a.push({
			id: t,
			name: typeof n == "string" && n.trim() ? n : null,
			ignored: r === !0,
			...i === "plain" || i === "hierarchical" ? { form: i } : {}
		});
	}
	let o = a.reduce((e, t) => Math.max(e, t.id), 0);
	return {
		next: typeof t == "number" && t > o ? Math.floor(t) : o + 1,
		epoch: typeof r == "string" ? r : "",
		written: R(i),
		people: a
	};
}
function P(e, t) {
	let n = e.next;
	return {
		id: n,
		table: {
			...e,
			next: n + 1,
			people: [...e.people, {
				id: n,
				...t
			}]
		}
	};
}
function F(e, t, n) {
	return {
		...e,
		people: e.people.map((e) => e.id === t ? {
			...e,
			...n
		} : e)
	};
}
function I(e, t) {
	return {
		...e,
		people: e.people.filter((e) => e.id !== t)
	};
}
function L(e, t) {
	let n = t.trim().toLowerCase();
	return e.people.find((e) => e.name !== null && e.name.toLowerCase() === n);
}
function R(e) {
	let t = {};
	if (typeof e != "object" || !e || Array.isArray(e)) return t;
	for (let [n, r] of Object.entries(e)) {
		if (!n || !Array.isArray(r)) continue;
		let e = [...new Set(r.filter((e) => typeof e == "string" && e.length > 0))];
		e.length && (t[n] = e);
	}
	return t;
}
//#endregion
//#region src/people.ts
var ae = {
	named: [],
	unnamed: [],
	ignored: [],
	hidden: 0,
	unnamedFaces: /* @__PURE__ */ new Map(),
	scannedPhotos: 0
}, oe = 8, se = 5, ce = ":", le = (e) => `${e.photoId}${ce}${e.index}`, z = (e) => [...new Set(e)], ue = class {
	host;
	engine;
	changed;
	pacing;
	cluster;
	photos = /* @__PURE__ */ new Map();
	checked = /* @__PURE__ */ new Set();
	table;
	auto = null;
	scanning = !1;
	generation = 0;
	view = ae;
	constructor(e, t, n = () => void 0, r = f, i = (e, t) => g(e, t, r)) {
		this.host = e, this.engine = t, this.changed = n, this.pacing = r, this.cluster = i, this.table = this.withEpoch(e.loadTable());
	}
	withEpoch(e) {
		if (e.epoch) return e;
		let t = {
			...e,
			epoch: j()
		};
		return this.host.saveTable(t), t;
	}
	async stale() {
		return this.host.loadTable().epoch !== this.table.epoch && (await this.reloadTable(), !0);
	}
	async sync() {
		this.table = this.withEpoch(this.host.loadTable());
		let e = this.host.photoIds().filter((e) => !this.checked.has(e));
		for (let t of e) this.checked.add(t);
		let t = 0;
		await Promise.all(Array.from({ length: Math.min(oe, e.length) }, async () => {
			for (; t < e.length;) {
				let n = e[t++], r = T(await this.host.readData(n).catch(() => null));
				r && (r.epoch === this.table.epoch ? r.model === "yunet-2026may+sface-2021dec-int8" && this.photos.set(n, r) : this.host.writeData(n, null));
			}
		})), await this.regroup();
	}
	isScanned(e) {
		return this.photos.has(e);
	}
	get busy() {
		return this.scanning;
	}
	face(e) {
		return this.photos.get(e.photoId)?.faces[e.index];
	}
	async scan(e, t = {}) {
		if (this.scanning) throw Error("People is already scanning.");
		this.scanning = !0, await this.stale();
		let n = {
			scanned: 0,
			alreadyScanned: 0,
			failed: 0,
			faces: 0,
			firstError: null,
			cancelled: !1
		}, r = z(e).filter((e) => {
			let t = this.photos.has(e);
			return t && n.alreadyScanned++, !t;
		}), i = [], a = this.host.prefs(), o = {
			..._,
			minScore: a.minScore
		}, s = (e) => {
			n.failed++, n.firstError ??= e instanceof Error ? e.message : String(e);
		}, c = (e) => this.host.frame(e).then((e) => e ?? /* @__PURE__ */ Error("Safelight couldn't draw the photo."), (e) => e instanceof Error ? e : Error(String(e))), l = 0;
		try {
			let e = r.length ? c(r[0]) : null;
			for (let a = 0; a < r.length; a++) {
				if (t.signal?.aborted) {
					n.cancelled = !0;
					break;
				}
				let u = r[a], d = await e ?? await c(u);
				if (e = a + 1 < r.length ? c(r[a + 1]) : null, d instanceof Error) s(d);
				else try {
					let e = await this.readPhoto(u, d, o);
					i.push(...e), n.scanned++, n.faces += e.length, l = 0;
				} catch (e) {
					if (s(e), ++l >= 3) throw e;
				}
				t.onProgress?.({
					done: a + 1,
					total: r.length,
					faces: n.faces
				}), (a + 1) % se === 0 && i.length && await this.integrate(i.splice(0));
			}
			i.length ? await this.integrate(i.splice(0)) : await this.refreshView();
		} catch (e) {
			throw i.length && await this.integrate(i.splice(0)), e;
		} finally {
			this.scanning = !1;
		}
		return n;
	}
	async readPhoto(e, t, n) {
		let r = await this.engine.scan(t, n), { width: i, height: a } = r, o = [];
		for (let e of r.faces) o.push({
			box: [
				e.box.x / i,
				e.box.y / a,
				e.box.w / i,
				e.box.h / a
			],
			landmarks: e.landmarks.map((e, t) => e / (t % 2 == 0 ? i : a)),
			score: e.score,
			person: 0,
			picture: await this.host.encodePicture(e.crop, 64),
			embedding: e.embedding
		});
		let s = {
			model: ee,
			epoch: this.table.epoch,
			width: i,
			height: a,
			faces: o
		};
		return this.photos.set(e, s), this.persist(e), this.checked.add(e), o.map((t, n) => ({
			photoId: e,
			index: n,
			embedding: t.embedding
		}));
	}
	async integrate(e) {
		let t = this.host.prefs(), n = [];
		if (t.autoTag) {
			let r = this.namedGroups(), i = /* @__PURE__ */ new Map();
			for (let a of e) {
				let e = null, o = t.threshold;
				for (let [t, n] of r) {
					let r = s(a.embedding, n);
					r >= o && (e = t, o = r);
				}
				e === null ? n.push(a) : i.set(e, [...i.get(e) ?? [], a]);
			}
			for (let [e, t] of i) {
				let n = this.table.people.find((t) => t.id === e)?.name, r = z(t.map((e) => e.photoId));
				await this.undoable(`keywording of ${t.length === 1 ? "a new face" : `${t.length} new faces`} as “${n ?? "someone"}”`, r, async () => {
					this.pin(t, e), n && await this.write(r, A(n, this.formOf(e)));
				});
			}
		} else n.push(...e);
		this.auto && await m(this.auto, n, t.threshold, this.pacing), await this.refreshView();
	}
	namedGroups() {
		let e = /* @__PURE__ */ new Map();
		for (let [t, n] of this.photos) n.faces.forEach((n, r) => {
			n.person && e.set(n.person, [...e.get(n.person) ?? [], {
				photoId: t,
				index: r,
				embedding: n.embedding
			}]);
		});
		let t = /* @__PURE__ */ new Map();
		for (let n of this.table.people) {
			let r = n.name && !n.ignored ? o(e.get(n.id) ?? []) : null;
			r && t.set(n.id, r);
		}
		return t;
	}
	pin(e, t) {
		let n = /* @__PURE__ */ new Set();
		for (let r of e) {
			let e = this.photos.get(r.photoId)?.faces[r.index];
			e && (e.person = t, n.add(r.photoId));
		}
		for (let e of n) this.persist(e);
		this.auto &&= l(this.auto, new Set(e.map(u)));
	}
	persist(e) {
		let t = this.photos.get(e);
		t && (this.host.loadTable().epoch === t.epoch ? this.host.writeData(e, w(t)) : this.photos.delete(e));
	}
	async write(e, t) {
		let n = new Set(this.host.photosWith([t])), r = e.filter((e) => !n.has(e));
		if (r.length) {
			let e = new Set(this.table.written[t] ?? []);
			for (let t of r) e.add(t);
			this.saveTable({
				...this.table,
				written: {
					...this.table.written,
					[t]: [...e]
				}
			});
		}
		await this.host.addKeywords([...e], [t]);
	}
	async takeOff(e, t) {
		let n = { ...this.table.written };
		for (let r of t) {
			let t = (n[r] ?? []).filter((t) => !e.includes(t));
			t.length ? n[r] = t : delete n[r];
		}
		this.saveTable({
			...this.table,
			written: n
		}), await this.host.removeKeywords([...e], [...t]);
	}
	snapshot(e) {
		let t = /* @__PURE__ */ new Map();
		for (let n of e) {
			let e = this.photos.get(n);
			e && t.set(n, e.faces.map((e) => e.person));
		}
		return {
			epoch: this.table.epoch,
			table: this.table,
			persons: t
		};
	}
	async putBack(e) {
		if (e.epoch === this.table.epoch) {
			this.saveTable({
				...e.table,
				next: Math.max(e.table.next, this.table.next)
			});
			for (let [t, n] of e.persons) {
				let e = this.photos.get(t);
				e && (n.forEach((t, n) => {
					e.faces[n] && (e.faces[n].person = t);
				}), this.persist(t));
			}
			await this.regroup();
		}
	}
	async undoable(e, t, n) {
		let r = this.snapshot(t), i = null;
		await this.host.group(e, async () => {
			await n(), i = this.snapshot(t);
		}, {
			onUndo: () => void this.putBack(r),
			onRedo: () => {
				i && this.putBack(i);
			}
		});
	}
	saveTable(e) {
		this.table = e, this.host.saveTable(e);
	}
	regroup() {
		return this.auto = null, this.refreshView();
	}
	async refreshView() {
		let e = ++this.generation, t = this.host.prefs(), n = new Set(this.host.photoIds()), r = /* @__PURE__ */ new Map(), i = [], a = new Set(this.table.people.map((e) => e.id)), o = 0;
		for (let [e, t] of this.photos) n.has(e) && (o++, t.faces.forEach((t, n) => {
			let o = {
				photoId: e,
				index: n,
				embedding: t.embedding
			};
			t.person && a.has(t.person) ? r.set(t.person, [...r.get(t.person) ?? [], o]) : i.push(o);
		}));
		let s = this.auto ?? await this.cluster(i, t.threshold);
		if (e !== this.generation) return;
		this.auto = s;
		let c = (e) => this.face(e)?.score ?? 0, l = (e, t, n, r, i) => {
			let a = [...i].sort((e, t) => c(t) - c(e));
			return {
				key: e,
				person: t,
				name: n,
				keyword: this.keywordOf(n, t),
				ignored: r,
				faces: a,
				photoIds: z(a.map((e) => e.photoId))
			};
		}, u = [], d = [], f = [];
		for (let e of this.table.people) {
			let t = r.get(e.id);
			if (!t?.length) continue;
			let n = l(`p${e.id}`, e.id, e.name, e.ignored, t);
			(e.ignored ? f : e.name ? u : d).push(n);
		}
		let p = 0;
		for (let e of s) {
			let n = [...e.faces].sort((e, t) => c(t) - c(e))[0], r = l(`a${ce}${le(n)}`, null, null, !1, e.faces);
			r.photoIds.length >= t.minPhotos ? d.push(r) : p++;
		}
		let m = /* @__PURE__ */ new Map();
		for (let e of d) if (!(e.person !== null && e.photoIds.length < t.minPhotos)) for (let t of e.faces) m.set(t.photoId, (m.get(t.photoId) ?? 0) + 1);
		u.sort((e, t) => (e.name ?? "").localeCompare(t.name ?? "")), d.sort((e, t) => t.photoIds.length - e.photoIds.length || t.faces.length - e.faces.length), f.sort((e, t) => t.faces.length - e.faces.length), this.view = {
			named: u,
			unnamed: d,
			ignored: f,
			hidden: p,
			unnamedFaces: m,
			scannedPhotos: o
		}, this.changed(this.view);
	}
	find(e) {
		return [
			...this.view.named,
			...this.view.unnamed,
			...this.view.ignored
		].find((t) => t.key === e);
	}
	formOf(e) {
		return this.table.people.find((t) => t.id === e)?.form ?? this.host.prefs().keywordForm;
	}
	keywordOf(e, t) {
		return e ? A(e, this.formOf(t)) : null;
	}
	async name(e, t) {
		if (await this.stale()) return;
		let n = this.find(e), r = t.trim();
		if (!n || !r || n.name === r) return;
		let i = L(this.table, r);
		if (i && i.id !== n.person) {
			let t = this.view.named.find((e) => e.person === i.id);
			if (t) return this.merge(e, t.key);
		}
		let a = n.keyword, o = i?.form ?? this.host.prefs().keywordForm, s = A(r, o), c = n.name === null ? `naming of “${r}”` : `rename of “${n.name}” to “${r}”`;
		await this.undoable(c, n.photoIds, async () => {
			if (i && i.id !== n.person) this.pin(n.faces, i.id);
			else if (n.person === null) {
				let e = P(this.table, {
					name: r,
					ignored: !1,
					form: o
				});
				this.saveTable(e.table), this.pin(n.faces, e.id);
			} else this.saveTable(F(this.table, n.person, {
				name: r,
				form: o
			}));
			a && a !== s && await this.takeOff(n.photoIds, [a]), s && await this.write(n.photoIds, s);
		}), await this.refreshView();
	}
	async unname(e) {
		if (await this.stale()) return;
		let t = this.find(e);
		if (!t || t.person === null || t.name === null) return;
		let n = t.keyword;
		await this.undoable(`removal of the name “${t.name}”`, t.photoIds, async () => {
			this.saveTable(F(this.table, t.person ?? 0, { name: null })), n && await this.takeOff(t.photoIds, [n]);
		}), await this.refreshView();
	}
	async forgetAll(e) {
		if (this.scanning) throw Error("People is scanning: stop it first.");
		let t = this.table.written;
		e.keywords && await this.host.group("removal of the People keywords", async () => {
			for (let [e, n] of Object.entries(t)) await this.host.removeKeywords(n, [e]);
		}), this.saveTable({
			next: Math.max(this.table.next, this.host.loadTable().next),
			epoch: j(),
			written: e.keywords ? {} : t,
			people: []
		});
		for (let e of z([...this.host.photoIds(), ...this.photos.keys()])) this.host.writeData(e, null);
		this.photos.clear(), this.checked.clear(), await this.regroup();
	}
	async merge(e, t) {
		if (await this.stale()) return;
		let n = this.find(e), r = this.find(t);
		if (!n || !r || n.key === r.key) return;
		let i = `merge of “${n.name ?? "an unnamed person"}” into “${r.name ?? "an unnamed person"}”`;
		await this.undoable(i, z([...n.photoIds, ...r.photoIds]), async () => {
			let e = this.table, t = r.person ?? n.person, i = r.name ?? n.name;
			if (t === null) {
				let n = P(e, {
					name: i,
					ignored: !1,
					form: this.host.prefs().keywordForm
				});
				e = n.table, t = n.id;
			} else i !== null && (t === r.person ? r.name : n.name) === null && (e = F(e, t, { name: i }));
			e = F(e, t, { ignored: !1 });
			for (let i of [n, r]) i.person !== null && i.person !== t && (e = I(e, i.person));
			this.saveTable(e), this.pin([...n.faces, ...r.faces], t);
			let a = e.people.find((e) => e.id === t), o = i ? A(i, a?.form ?? this.host.prefs().keywordForm) : null;
			for (let e of [n, r]) e.keyword && e.keyword !== o && await this.takeOff(e.photoIds, [e.keyword]);
			o && await this.write(z([...n.photoIds, ...r.photoIds]), o);
		}), await this.refreshView();
	}
	async removeFace(e) {
		if (await this.stale()) return;
		let t = [
			...this.view.named,
			...this.view.unnamed,
			...this.view.ignored
		].find((t) => t.faces.some((t) => t.photoId === e.photoId && t.index === e.index));
		if (!t) return;
		let n = t.faces.some((t) => t.photoId === e.photoId && t.index !== e.index), r = t.keyword;
		await this.undoable(`removal of a face from ${t.name ? `“${t.name}”` : "an unnamed person"}`, [e.photoId], async () => {
			let t = P(this.table, {
				name: null,
				ignored: !1
			});
			this.saveTable(t.table), this.pin([e], t.id), r && !n && await this.takeOff([e.photoId], [r]);
		}), await this.refreshView();
	}
	async ignore(e) {
		if (await this.stale()) return;
		let t = this.find(e);
		if (t && t.name === null) {
			if (t.person === null) {
				let e = P(this.table, {
					name: null,
					ignored: !0
				});
				this.saveTable(e.table), this.pin(t.faces, e.id);
			} else this.saveTable(F(this.table, t.person, { ignored: !0 }));
			await this.refreshView();
		}
	}
	async restore(e) {
		if (await this.stale()) return;
		let t = this.find(e);
		t && t.person !== null && (this.saveTable(F(this.table, t.person, { ignored: !1 })), await this.refreshView());
	}
	async reloadTable() {
		let e = this.host.loadTable();
		if (JSON.stringify(e) === JSON.stringify(this.table)) return;
		let t = e.epoch !== this.table.epoch;
		this.table = this.withEpoch(e), t ? (this.photos.clear(), this.checked.clear(), await this.sync()) : await this.regroup();
	}
	dispose() {
		this.engine.dispose();
	}
}, de = () => ({
	view: ae,
	prefs: E,
	scanning: !1,
	done: 0,
	total: 0,
	faces: 0,
	download: null,
	error: null,
	selected: [],
	focus: null,
	mergeFrom: null,
	renaming: null,
	search: ""
}), B = null;
function V() {
	return B ??= t.stores.create()(de), B;
}
function fe() {
	B = null;
}
//#endregion
//#region src/Badge.tsx
function pe({ photo: n }) {
	let r = V()((e) => e.prefs.badge), i = V()((e) => e.view.unnamedFaces.get(n.id) ?? 0), a = t.i18n.useT();
	return !r || i === 0 ? null : /* @__PURE__ */ e.createElement(t.components.ThumbnailBadge, { title: a("{count} faces without a name", { count: i }) }, `☺ ${i}`);
}
//#endregion
//#region src/filter.ts
var me = "people.person";
function he(e, t) {
	let n = e.keywords.length > 0 || e.photoIds.size > 0;
	return {
		id: me,
		test: (t) => !n || e.photoIds.has(t.id) || e.keywords.some((e) => t.keywords.includes(e)),
		reads: n && e.keywords.length ? ["keywords"] : [],
		onClear: t
	};
}
//#endregion
//#region src/actions.ts
var H = null, U = null, W = /* @__PURE__ */ new Map();
function ge(e) {
	H = e;
}
function _e() {
	U?.abort(), U = null, H = null, ve();
}
function ve() {
	for (let e of W.values()) URL.revokeObjectURL(e);
	W.clear();
}
async function ye(e) {
	let n = H;
	if (n) try {
		await n.people.forgetAll({ keywords: e }), ve(), V().setState({
			selected: [],
			focus: null,
			mergeFrom: null,
			error: null
		});
		let { t: r } = t.i18n;
		t.ui.notify({
			message: r(e ? "Forgot all face data and removed the People keywords." : "Forgot all face data."),
			tone: "success"
		});
	} catch (e) {
		t.ui.notify({
			message: xe(e),
			tone: "error"
		});
	}
}
function be() {
	return H;
}
var xe = (e) => e instanceof Error ? e.message : String(e);
function Se(e, t) {
	let n = `${t.photoId}:${t.index}`, r = W.get(n);
	if (r) return r;
	let i = e.face(t);
	if (!i || i.picture.length === 0) return;
	let a = URL.createObjectURL(new Blob([i.picture.slice()], { type: "image/jpeg" }));
	return W.set(n, a), a;
}
async function Ce(e, n) {
	let r = new OffscreenCanvas(n, n), i = r.getContext("2d");
	if (!i) throw Error(t.i18n.t("A face's picture couldn't be made."));
	i.putImageData(new ImageData(new Uint8ClampedArray(e), n, n), 0, 0);
	let a = await r.convertToBlob({
		type: "image/jpeg",
		quality: .85
	});
	return new Uint8Array(await a.arrayBuffer());
}
async function G(e) {
	let n = H, r = V();
	if (!n || r.getState().scanning || e.length === 0) return;
	let i = new AbortController();
	U = i, r.setState({
		scanning: !0,
		done: 0,
		total: e.length,
		faces: 0,
		error: null
	});
	let a = null, { t: o } = t.i18n, s = {
		label: o("Cancel"),
		run: () => i.abort()
	};
	try {
		a = t.ui.notify({
			message: o("Reading faces"),
			progress: 0,
			action: s
		}), await x(n.models) || (r.setState({ download: 0 }), a.update({
			message: o("Downloading the face models (about 10 MB, once)"),
			progress: 0
		}), await ne(n.models, (e) => {
			r.setState({ download: e }), a?.update({ progress: e });
		}, i.signal), r.setState({ download: null })), a.update({
			message: o("Reading faces in {count} photos", { count: e.length }),
			progress: 0
		});
		let c = await n.people.scan(e, {
			signal: i.signal,
			onProgress: (e) => {
				r.setState({
					done: e.done,
					total: e.total,
					faces: e.faces
				}), a?.update({
					message: o("Reading faces: {done} of {total}, {count} faces found", {
						done: e.done,
						total: e.total,
						count: e.faces
					}),
					progress: e.done / e.total
				});
			}
		}), l = o("{count} photos", { count: c.scanned }), u = c.cancelled ? o("Stopped after {photos}: {count} faces found.", {
			photos: l,
			count: c.faces
		}) : c.failed > 0 ? [o("Read {photos}, {count} faces found.", {
			photos: l,
			count: c.faces
		}), o("{count} photos couldn't be read: {reason}", {
			count: c.failed,
			reason: c.firstError ?? o("unknown reason")
		})].join(" ") : c.scanned === 0 ? o("Those photos have been scanned already.") : o("Read {photos}: {count} faces found.", {
			photos: l,
			count: c.faces
		});
		a.update({
			message: u,
			tone: c.failed > 0 ? "warning" : "success",
			progress: null,
			action: null
		});
	} catch (e) {
		i.signal.aborted ? a?.update({
			message: o("Stopped."),
			tone: "info",
			progress: null,
			action: null
		}) : (r.setState({ error: xe(e) }), a?.update({
			message: xe(e),
			tone: "error",
			progress: null,
			action: null
		})), n.people.regroup();
	} finally {
		r.setState({
			scanning: !1,
			download: null
		}), U === i && (U = null);
	}
}
function we() {
	U?.abort();
}
function K() {
	let { selected: e, view: n } = V().getState(), r = [
		...n.named,
		...n.unnamed,
		...n.ignored
	].filter((t) => e.includes(t.key)), i = r.flatMap((e) => e.keyword ? [e.keyword] : []), a = new Set(r.filter((e) => e.keyword === null).flatMap((e) => e.photoIds));
	t.registerGridFilter(he({
		keywords: i,
		photoIds: a
	}, Te));
}
function Te() {
	V().setState({ selected: [] }), K();
}
function Ee(e) {
	let { selected: t } = V().getState();
	V().setState({
		selected: t.includes(e) ? t.filter((t) => t !== e) : [...t, e],
		focus: e
	}), K();
}
//#endregion
//#region src/ForgetSettings.tsx
var De = {
	open: "Delete the faces, pictures and descriptions kept with photos, and everyone named, merged or set aside. In this project they go now; in any other project they are ignored and deleted the next time it is opened. Your photos are untouched.",
	keywords: "Also take the People keywords off the photos they were written on. Keywords you added yourself stay."
};
async function Oe() {
	let { t: e } = t.i18n, n = await t.ui.choiceDialog({
		title: e("Forget all face data"),
		message: [
			e("People's faces and names will be deleted in this project now, and in any other project the next time it is opened, so they can't come back from there. This can't be undone; scanning the photos again finds the faces again."),
			"",
			e("The keywords People wrote on photos can come off too. Keywords you added yourself stay.")
		].join("\n"),
		choices: [{
			value: "faces-and-keywords",
			label: e("Forget faces and keywords"),
			danger: !0
		}, {
			value: "faces",
			label: e("Forget faces"),
			danger: !0
		}]
	});
	n && await ye(n === "faces-and-keywords");
}
function ke() {
	let { Button: n, Field: r, NumberInput: i, Section: a, Select: o, Toggle: s } = t.ui, [, c] = e.useReducer((e) => e + 1, 0), l = t.i18n.useT();
	e.useEffect(() => t.settings.onChange(() => c()), []);
	let u = (n) => {
		let r = (e) => t.settings.set(n.key, e);
		switch (n.type) {
			case "boolean": return /* @__PURE__ */ e.createElement(s, {
				checked: t.settings.get(n.key, n.default),
				onChange: r,
				ariaLabel: l(n.label)
			});
			case "number": return /* @__PURE__ */ e.createElement(i, {
				value: t.settings.get(n.key, n.default),
				onChange: r,
				...n.min === void 0 ? {} : { min: n.min },
				...n.max === void 0 ? {} : { max: n.max },
				...n.step === void 0 ? {} : { step: n.step },
				"aria-label": l(n.label)
			});
			case "select": return /* @__PURE__ */ e.createElement(o, {
				value: t.settings.get(n.key, n.default),
				onChange: r,
				options: n.options.map((e) => ({
					...e,
					label: l(e.label)
				})),
				ariaLabel: l(n.label)
			});
			default: return null;
		}
	};
	return /* @__PURE__ */ e.createElement(e.Fragment, null, O.map((t) => /* @__PURE__ */ e.createElement(r, {
		key: t.key,
		label: l(t.label),
		...t.hint ? { hint: l(t.hint) } : {}
	}, u(t))), /* @__PURE__ */ e.createElement(a, { title: l("Face data") }, /* @__PURE__ */ e.createElement(n, {
		variant: "danger",
		title: l(De.open),
		onClick: () => void Oe()
	}, l("Forget all face data…"))));
}
//#endregion
//#region src/cluster-worker.ts?worker&inline
var Ae = "(function(){function e(e,t){let n=0;for(let r=0;r<e.length;r++)n+=e[r]*t[r];return n}function t(e){return{faces:[e],sum:Float32Array.from(e.embedding),norm:1}}function n(t,n){return n.faces.length===0?0:e(t,n.sum)/n.faces.length}function r(t,n){return t.faces.length===0||n.faces.length===0?0:e(t.sum,n.sum)/(t.faces.length*n.faces.length)}function i(t,n){t.faces.push(...n.faces);for(let e=0;e<t.sum.length;e++)t.sum[e]+=n.sum[e];t.norm=Math.sqrt(e(t.sum,t.sum))}let a={budgetMs:20,now:()=>performance.now(),yieldNow:()=>new Promise(e=>setTimeout(e,0))},o={budgetMs:1/0,now:()=>0,yieldNow:()=>Promise.resolve()};function s(e){let t=e.now();return async()=>{e.now()-t<e.budgetMs||(await e.yieldNow(),t=e.now())}}async function c(r,i,o,c=a){let u=s(c),d=/* @__PURE__ */ new Set;for(let a of i){let i=null,s=o;for(let e of r){let t=n(a.embedding,e);t>=s&&(i=e,s=t)}if(i){i.faces.push(a);for(let e=0;e<i.sum.length;e++)i.sum[e]+=a.embedding[e];i.norm=Math.sqrt(e(i.sum,i.sum)),d.add(i)}else{let e=t(a);r.push(e),d.add(e)}await u()}return l(r,d,o,u)}async function l(e,t,n,a){let o=!0;for(;o;){o=!1;for(let s of[...t]){if(!e.includes(s)){t.delete(s);continue}let c=null,l=n;for(let t of e){if(t===s)continue;let e=r(s,t);e>=l&&(c=t,l=e)}if(c){let n=e.indexOf(s)<e.indexOf(c)?s:c,r=n===s?c:s;i(n,r),e.splice(e.indexOf(r),1),t.delete(r),t.add(n),o=!0}await a()}}return e}function u(e,t,n=a){return c([],e,t,n)}onmessage=async e=>{let{id:t,embeddings:n,size:r,threshold:i}=e.data;try{let e=n.length/r,a=await u(Array.from({length:e},(e,t)=>({photoId:``,index:t,embedding:n.subarray(t*r,(t+1)*r)})),i,o),s=new Int32Array(e);a.forEach((e,t)=>e.faces.forEach(e=>s[e.index]=t));let c={id:t,assignment:s,groups:a.length};postMessage(c,{transfer:[s.buffer]})}catch(e){let n={id:t,error:e instanceof Error?e.message:String(e)};postMessage(n)}}})();\n//# sourceMappingURL=cluster-worker-DTZ6C051.js.map", je = typeof self < "u" && self.Blob && new Blob(["(self.URL || self.webkitURL).revokeObjectURL(self.location.href);", Ae], { type: "text/javascript;charset=utf-8" });
function Me(e) {
	let t;
	try {
		if (t = je && (self.URL || self.webkitURL).createObjectURL(je), !t) throw "";
		let n = new Worker(t, { name: e?.name });
		return n.addEventListener("error", () => {
			(self.URL || self.webkitURL).revokeObjectURL(t);
		}), n;
	} catch {
		return new Worker("data:text/javascript;charset=utf-8," + encodeURIComponent(Ae), { name: e?.name });
	}
}
//#endregion
//#region src/cluster-engine.ts
function Ne(e = {}) {
	let t = e.open ?? (() => new Me({ name: "People grouping" })), n = e.pacing ?? f, r = /* @__PURE__ */ new Set(), i = 1, a = (e, n) => new Promise((a, s) => {
		let c = e[0]?.embedding.length ?? 0, l = new Float32Array(e.length * c);
		e.forEach((e, t) => l.set(e.embedding, t * c));
		let u = t(), d = {
			worker: u,
			stop: () => {
				u.terminate(), r.delete(d), s(/* @__PURE__ */ Error("Grouping was stopped."));
			}
		};
		r.add(d);
		let f = i++, p = () => {
			u.terminate(), r.delete(d);
		};
		u.onmessage = ({ data: t }) => {
			if (t.id !== f) return;
			if (p(), "error" in t) return s(Error(t.error));
			let n = Array.from({ length: t.groups }, () => []);
			e.forEach((e, r) => n[t.assignment[r]].push(e)), a(n.flatMap((e) => o(e) ?? []));
		}, u.onerror = (e) => {
			p(), s(Error(e.message || "The grouping worker stopped."));
		};
		let m = {
			id: f,
			embeddings: l,
			size: c,
			threshold: n
		};
		u.postMessage(m, [l.buffer]);
	}), s = async (e, t) => {
		if (e.length === 0) return [];
		try {
			return await a(e, t);
		} catch (r) {
			if (r instanceof Error && r.message === "Grouping was stopped.") throw r;
			return g(e, t, n);
		}
	};
	return s.dispose = () => {
		for (let e of [...r]) e.stop();
	}, s;
}
//#endregion
//#region src/faces/face-worker.ts?worker&inline
var Pe = "(function(){let e=[38.2946,51.6963,73.5318,51.5014,56.0252,71.7366,41.5493,92.3655,70.7299,92.2041];function t(e,t){let n=e.length/2,r=0,i=0,a=0,o=0;for(let s=0;s<n;s++)r+=e[2*s],i+=e[2*s+1],a+=t[2*s],o+=t[2*s+1];r/=n,i/=n,a/=n,o/=n;let s=0,c=0,l=0;for(let u=0;u<n;u++){let n=e[2*u]-r,d=e[2*u+1]-i,f=t[2*u]-a,p=t[2*u+1]-o;s+=n*f+d*p,c+=n*p-d*f,l+=n*n+d*d}if(l===0)return{a:1,b:0,tx:a-r,ty:o-i};let u=s/l,d=c/l;return{a:u,b:d,tx:a-(u*r-d*i),ty:o-(d*r+u*i)}}function n(e,t,n){return[e.a*t-e.b*n+e.tx,e.b*t+e.a*n+e.ty]}function r(e){let t=e.a*e.a+e.b*e.b,n=e.a/t,r=-e.b/t;return{a:n,b:r,tx:-(n*e.tx-r*e.ty),ty:-(r*e.tx+n*e.ty)}}function i(e,t,n,r){let i=Math.floor(t),a=Math.floor(n),o=t-i,s=n-a,c=(t,n)=>t<0||n<0||t>=e.width||n>=e.height?0:e.data[(n*e.width+t)*4+r];return(c(i,a)*(1-o)+c(i+1,a)*o)*(1-s)+(c(i,a+1)*(1-o)+c(i+1,a+1)*o)*s}function a(a,o){let s=r(t(o,e)),c=12544,l=new Float32Array(3*c);for(let e=0;e<112;e++)for(let t=0;t<112;t++){let[r,o]=n(s,t,e);for(let n=0;n<3;n++)l[n*c+e*112+t]=i(a,r,o,n)}return l}function o(e,t,n,r){let a=Math.max(t.w,t.h)*n,o=t.x+t.w/2-a/2,s=t.y+t.h/2-a/2,c=new Uint8ClampedArray(r*r*4),l=(e,t)=>Math.min(t,Math.max(0,e));for(let t=0;t<r;t++)for(let n=0;n<r;n++){let u=l(o+(n+.5)/r*a-.5,e.width-1),d=l(s+(t+.5)/r*a-.5,e.height-1),f=(t*r+n)*4;for(let t=0;t<3;t++)c[f+t]=i(e,u,d,t);c[f+3]=255}return c}function s(e,t,n){if(t===e.width&&n===e.height)return e;let r=new Uint8ClampedArray(t*n*4),a=e.width/t,o=e.height/n,s=Math.max(1,Math.min(4,Math.floor(Math.min(a,o))));for(let c=0;c<n;c++)for(let n=0;n<t;n++){let l=(c*t+n)*4;for(let t=0;t<3;t++){let u=0;for(let r=0;r<s;r++)for(let l=0;l<s;l++)u+=i(e,(n+(l+.5)/s)*a-.5,(c+(r+.5)/s)*o-.5,t);r[l+t]=u/(s*s)}r[l+3]=255}return{data:r,width:t,height:n}}let c=[8,16,32];function l(e,t,n,r){let i=[];for(let a of c){let o=Math.ceil(t/a),s=Math.ceil(n/a),c=e[`cls_${a}`],l=e[`obj_${a}`],u=e[`bbox_${a}`],d=e[`kps_${a}`];if(!c||!l||!u||!d)throw Error(`The face model gave no answer for stride ${a}.`);for(let e=0;e<s;e++)for(let t=0;t<o;t++){let n=e*o+t,s=Math.sqrt(Math.min(1,Math.max(0,c[n]))*Math.min(1,Math.max(0,l[n])));if(s<r)continue;let f=(t+u[n*4])*a,p=(e+u[n*4+1])*a,m=Math.exp(u[n*4+2])*a,h=Math.exp(u[n*4+3])*a,g=[];for(let r=0;r<5;r++)g.push((d[n*10+2*r]+t)*a,(d[n*10+2*r+1]+e)*a);i.push({box:{x:f-m/2,y:p-h/2,w:m,h},landmarks:g,score:s})}}return i}function u(e,t){let n=Math.min(e.x+e.w,t.x+t.w)-Math.max(e.x,t.x),r=Math.min(e.y+e.h,t.y+t.h)-Math.max(e.y,t.y);if(n<=0||r<=0)return 0;let i=n*r;return i/(e.w*e.h+t.w*t.h-i)}function d(e,t){let n=[];for(let r of[...e].sort((e,t)=>t.score-e.score))n.every(e=>u(e.box,r.box)<=t)&&n.push(r);return n}function f(e,t,n){let r=Math.max(e,t),i=[];for(let a of n){let n=Math.min(1,a/r),o={width:Math.max(1,Math.round(e*n)),height:Math.max(1,Math.round(t*n))};i.some(e=>e.width===o.width&&e.height===o.height)||i.push(o)}return i}function p(e){let t=Math.ceil(e.width/32)*32,n=Math.ceil(e.height/32)*32,r=t*n,i=new Float32Array(3*r);for(let n=0;n<e.height;n++)for(let a=0;a<e.width;a++){let o=(n*e.width+a)*4,s=n*t+a;i[s]=e.data[o+2],i[r+s]=e.data[o+1],i[2*r+s]=e.data[o]}return{data:i,width:t,height:n}}function m(e){let t=0;for(let n=0;n<e.length;n++)t+=e[n]*e[n];let n=Math.sqrt(t),r=new Float32Array(e.length);if(n>0)for(let t=0;t<e.length;t++)r[t]=e[t]/n;return r}let h=4096,g=null;function _(e,t,n){if(!g){g=/* @__PURE__ */ new Uint8ClampedArray(4097);for(let e=0;e<=h;e++){let t=e/h;g[e]=Math.round(255*(t<=.0031308?12.92*t:1.055*t**(1/2.4)-.055))}}let r=new Uint8ClampedArray(t*n*4);for(let i=0;i<t*n;i++){for(let t=0;t<3;t++){let n=e[i*4+t];r[i*4+t]=g[n<=0?0:n>=1?h:Math.round(n*h)]}r[i*4+3]=255}return r}let v={minScore:.8,minFacePx:32,edges:[1600,640],maxFaces:64};async function y(e,t,n){let r=[];for(let i of f(t.width,t.height,n.edges)){let a=p(s(t,i.width,i.height)),o=await e(a),c=t.width/i.width,u=t.height/i.height;for(let e of l(o,a.width,a.height,n.minScore))r.push({score:e.score,box:{x:e.box.x*c,y:e.box.y*u,w:e.box.w*c,h:e.box.h*u},landmarks:e.landmarks.map((e,t)=>t%2==0?e*c:e*u)})}return d(r,.3).filter(e=>Math.min(e.box.w,e.box.h)>=n.minFacePx).slice(0,n.maxFaces)}async function b(e,t,n,r=v){let i=[];for(let s of await y(e,n,r))i.push({box:s.box,landmarks:s.landmarks,score:s.score,embedding:m(await t(a(n,s.landmarks))),crop:o(n,s.box,1.5,64)});return i}let x=null,S=null,C=null,w=(e,t=[])=>postMessage(e,{transfer:t}),T=e=>e instanceof Error?e.message:String(e);async function E(e){x=await import(\n/* @vite-ignore */\ne.ortUrl),x.env.wasm.wasmPaths=e.wasmBase,x.env.wasm.proxy=!1,x.env.wasm.numThreads=e.threads,x.env.wasm.initTimeout=e.initTimeoutMs;let t={executionProviders:[`wasm`],logSeverityLevel:3};S=await x.InferenceSession.create(new Uint8Array(e.detector),t),C=await x.InferenceSession.create(new Uint8Array(e.recognizer),t)}async function D(e){let t=x,n=S,r=C;if(!t||!n||!r)throw Error(`the face models aren't loaded`);let i=await b(async({data:e,width:r,height:i})=>{let a=await n.run({[n.inputNames[0]]:new t.Tensor(`float32`,e,[1,3,i,r])}),o={};for(let e of n.outputNames)o[e]=a[e].data;return o},async e=>{let n=(await r.run({[r.inputNames[0]]:new t.Tensor(`float32`,e,[1,3,112,112])}))[r.outputNames[0]].data;if(n.length!==128)throw Error(`the face model gave ${n.length} numbers, not 128`);return n},{data:_(e.frame,e.width,e.height),width:e.width,height:e.height},e.settings),a=i.flatMap(e=>[e.embedding.buffer,e.crop.buffer]);w({kind:`faces`,id:e.id,width:e.width,height:e.height,faces:i},a)}onmessage=e=>{let t=e.data;t.kind===`init`?E(t).then(()=>w({kind:`ready`}),e=>w({kind:`error`,message:T(e)})):D(t).catch(e=>w({kind:`error`,id:t.id,message:T(e)}))}})();\n//# sourceMappingURL=face-worker-BrIoQ_vL.js.map", Fe = typeof self < "u" && self.Blob && new Blob(["(self.URL || self.webkitURL).revokeObjectURL(self.location.href);", Pe], { type: "text/javascript;charset=utf-8" });
function Ie(e) {
	let t;
	try {
		if (t = Fe && (self.URL || self.webkitURL).createObjectURL(Fe), !t) throw "";
		let n = new Worker(t, { name: e?.name });
		return n.addEventListener("error", () => {
			(self.URL || self.webkitURL).revokeObjectURL(t);
		}), n;
	} catch {
		return new Worker("data:text/javascript;charset=utf-8," + encodeURIComponent(Pe), { name: e?.name });
	}
}
//#endregion
//#region src/faces/engine.ts
function Le() {
	return typeof crossOriginIsolated > "u" || !crossOriginIsolated ? 1 : Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
}
var Re = {
	initMs: 6e4,
	runMs: 12e4,
	idleMs: 6e4
}, q = (e, n) => Error(t.i18n.t(e, n)), ze = class {
	options;
	worker = null;
	starting = null;
	queue = Promise.resolve();
	idle = null;
	next = 1;
	pending = null;
	open;
	times;
	constructor(e) {
		this.options = e, this.open = e.open ?? (() => new Ie({ name: "People face models" })), this.times = e.times ?? Re;
	}
	async startWith(e) {
		let n = await this.options.loadModels(), r = this.open(), i = t.assetUrl("dist/ort/ort.wasm.min.mjs"), a = {
			kind: "init",
			ortUrl: i,
			wasmBase: new URL(".", i).href,
			threads: e,
			initTimeoutMs: this.times.initMs,
			detector: n.detector,
			recognizer: n.recognizer
		};
		try {
			return await new Promise((e, i) => {
				let o = setTimeout(() => i(q("The face models took too long to load.")), this.times.initMs + 5e3);
				r.onmessage = ({ data: n }) => {
					clearTimeout(o), n.kind === "ready" ? e() : i(q("The face models wouldn't load: {reason}", { reason: n.kind === "error" ? n.message : t.i18n.t("no answer") }));
				}, r.onerror = (e) => {
					clearTimeout(o), i(q("The face models' worker stopped: {reason}", { reason: e.message || t.i18n.t("unknown error") }));
				}, r.postMessage(a, [n.detector, n.recognizer]);
			}), r;
		} catch (e) {
			throw r.terminate(), e;
		}
	}
	ready() {
		if (this.worker) return Promise.resolve(this.worker);
		let e = this.options.threads ?? Le();
		return this.starting ??= this.startWith(e).catch((t) => e > 1 ? this.startWith(1) : Promise.reject(t)).then((e) => this.worker = e).finally(() => this.starting = null), this.starting;
	}
	run(e, n, r) {
		let i = this.next++;
		return new Promise((a, o) => {
			this.pending = o;
			let s = setTimeout(() => {
				this.stop(), o(q("Reading the photo's faces took too long and was stopped."));
			}, this.times.runMs);
			e.onmessage = ({ data: e }) => {
				e.kind !== "ready" && e.id === i && (clearTimeout(s), this.pending = null, e.kind === "faces" ? a({
					width: e.width,
					height: e.height,
					faces: e.faces
				}) : o(q("The faces couldn't be read: {reason}", { reason: e.message })));
			}, e.onerror = (e) => {
				clearTimeout(s), this.stop(), o(q("The face models' worker stopped: {reason}", { reason: e.message || t.i18n.t("unknown error") }));
			};
			let c = {
				kind: "scan",
				id: i,
				frame: n.data,
				width: n.width,
				height: n.height,
				settings: r
			};
			e.postMessage(c, [n.data.buffer]);
		});
	}
	scan(e, t) {
		let n = this.queue.then(async () => {
			this.idle && clearTimeout(this.idle);
			try {
				return await this.run(await this.ready(), e, t);
			} finally {
				this.idle = setTimeout(() => this.stop(), this.times.idleMs);
			}
		});
		return this.queue = n.catch(() => void 0), n;
	}
	stop() {
		this.worker?.terminate(), this.worker = null;
	}
	dispose() {
		this.idle && clearTimeout(this.idle), this.stop(), this.pending?.(q("The face models were stopped.")), this.pending = null;
	}
}, J = "safelight-people", Y = {
	empty: `${J}-empty`,
	root: J,
	scan: `${J}-scan`,
	progress: `${J}-progress`,
	chips: `${J}-chips`,
	face: `${J}-face`,
	faces: `${J}-faces`,
	tile: `${J}-tile`,
	tileImage: `${J}-tile-image`,
	tileRemove: `${J}-tile-remove`
}, X = {
	scan: "Find the faces in the selected photos and group the ones that look alike. The first time, this downloads the two face models (about 10 MB) and keeps them. Everything is read on this computer.",
	cancel: "Stop after the photo being read.",
	search: "Search the people by name.",
	row: "Click to show this person's photos. Double-click to name them.",
	scanShown: "Scan every photo the grid shows, in the open folder and with its filters on. Photos already scanned are skipped.",
	unname: "Take this name off: its keyword leaves their photos, and they go back to Unnamed, kept together.",
	hidden: "Unnamed people in fewer photos than Preferences ▸ People ▸ Show unnamed people in at least this many photos are left out of the list.",
	showHidden: "Show everyone: sets that preference to 1.",
	merge: "Merge this person into another: click the person they are the same as.",
	ignore: "Set this person aside: they leave the list and the grid marker.",
	restore: "Put this person back in the list.",
	notThis: "Not this person: take this face out of the group."
};
function Be(e) {
	return `
:where(.${Y.empty}) { padding: 0.75rem; }
:where(.${Y.root}) { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.75rem; }
:where(.${Y.scan}) { display: flex; flex-direction: column; gap: 0.375rem; }
:where(.${Y.progress}) { display: flex; flex-direction: column; gap: 0.25rem; }
:where(.${Y.chips}) { display: flex; flex-wrap: wrap; gap: 0.25rem; }
:where(.${Y.face}) { display: block; width: 1.25rem; height: 1.25rem; border-radius: 3px; object-fit: cover; background: ${e.surface3}; }
:where(.${Y.faces}) { display: grid; grid-template-columns: repeat(auto-fill, minmax(3.5rem, 1fr)); gap: 0.25rem; max-height: 14rem; overflow-y: auto; }
:where(.${Y.tile}) { position: relative; aspect-ratio: 1; }
:where(.${Y.tileImage}) { display: block; width: 100%; height: 100%; border-radius: 3px; object-fit: cover; border: 1px solid ${e.border}; }
:where(.${Y.tile} .${Y.tileRemove}) { position: absolute; top: 2px; right: 2px; opacity: 0; }
.${Y.tile} .${Y.tileRemove} { background: ${e.surface0}; }
.${Y.tile} .${Y.tileRemove}:hover { background: ${e.labelRed}; color: ${e.white}; }
.${Y.tile}:hover .${Y.tileRemove}, .${Y.tile} .${Y.tileRemove}:focus-visible { opacity: 1; }
`;
}
function Ve() {
	let { Button: n, Text: r, TextInput: i, List: a, ListGroup: o, ProgressBar: s, Callout: c, Section: l, Badge: u } = t.ui, d = t.i18n.useT(), f = (e) => e.name ?? d("Unnamed"), p = V(), m = p((e) => e.view), h = p((e) => e.scanning), g = p((e) => e.done), _ = p((e) => e.total), v = p((e) => e.faces), y = p((e) => e.download), b = p((e) => e.error), ee = p((e) => e.selected), te = p((e) => e.focus), x = p((e) => e.mergeFrom), ne = p((e) => e.renaming), S = p((e) => e.search), C = t.catalog.useTargetPhotos(), re = t.catalog.useVisiblePhotos({ without: [me] }), w = be(), T = e.useMemo(() => w ? re.filter((e) => !w.people.isScanned(e.id)) : [], [
		re,
		w,
		m
	]), E = e.useMemo(() => [
		...m.named,
		...m.unnamed,
		...m.ignored
	], [m]), D = S.trim().toLowerCase(), O = (e) => D ? e.filter((e) => (e.name ?? "").toLowerCase().includes(D)) : e, k = E.find((e) => e.key === te), A = E.find((e) => e.key === x), ie = (e) => {
		A && A.key !== e.key ? (p.setState({ mergeFrom: null }), w?.people.merge(A.key, e.key)) : Ee(e.key);
	}, j = (n) => {
		let r = w ? Se(w.people, n.faces[0]) : void 0, i = ne === n.key;
		return /* @__PURE__ */ e.createElement(t.ui.ListRow, {
			key: n.key,
			label: i && n.name === null ? "" : f(n),
			detail: n.photoIds.length,
			title: d(X.row),
			leading: r ? /* @__PURE__ */ e.createElement("img", {
				className: Y.face,
				src: r,
				alt: ""
			}) : void 0,
			selected: ee.includes(n.key),
			current: x === n.key,
			dimmed: n.ignored,
			onClick: () => ie(n),
			renaming: i,
			onRenamingChange: (e) => p.setState({ renaming: e ? n.key : null }),
			onRename: (e) => void w?.people.name(n.key, e),
			actions: n.ignored ? [{
				label: d("Restore"),
				title: d(X.restore),
				onClick: () => void w?.people.restore(n.key)
			}] : [{
				label: d("Merge"),
				icon: "⇄",
				title: d(X.merge),
				onClick: () => p.setState({ mergeFrom: n.key })
			}, ...n.name !== null && n.person !== null ? [{
				label: d("Remove name"),
				icon: "∅",
				title: d(X.unname),
				onClick: () => void w?.people.unname(n.key)
			}] : []],
			...!n.ignored && n.name === null ? {
				onRemove: () => void w?.people.ignore(n.key),
				removeLabel: d(X.ignore)
			} : {}
		});
	}, M = p((e) => e.prefs.minPhotos), N = d("{count} people seen in fewer than {min} photos", {
		count: m.hidden,
		min: M
	}), P = d(X.hidden), F = /* @__PURE__ */ e.createElement(n, {
		size: "sm",
		full: !0,
		title: d(X.showHidden),
		onClick: () => t.settings.set("minPhotos", 1)
	}, d("Show them")), I = O(m.ignored), L = O(m.named), R = O(m.unnamed);
	return /* @__PURE__ */ e.createElement("div", { className: Y.root }, /* @__PURE__ */ e.createElement("div", { className: Y.scan }, /* @__PURE__ */ e.createElement(n, {
		full: !0,
		disabled: h || C.length === 0,
		title: d(X.scan),
		onClick: () => void G(C.map((e) => e.id))
	}, C.length === 0 ? d("Scan photos") : d("Scan {count} photos", { count: C.length })), /* @__PURE__ */ e.createElement(n, {
		full: !0,
		size: "sm",
		disabled: h || T.length === 0,
		title: d(X.scanShown),
		onClick: () => void G(T.map((e) => e.id))
	}, T.length === 0 ? d("Scan all shown") : d("Scan all {count} photos shown", { count: T.length })), h && /* @__PURE__ */ e.createElement("div", { className: Y.progress }, /* @__PURE__ */ e.createElement(s, {
		value: y === null ? _ ? g / _ : 0 : y,
		label: d(y === null ? "Reading faces" : "Downloading the face models")
	}), /* @__PURE__ */ e.createElement(r, { tone: "muted" }, y === null ? d("{done} of {total} photos, {count} faces", {
		done: g,
		total: _,
		count: v
	}) : d("Downloading the face models")), /* @__PURE__ */ e.createElement(n, {
		size: "sm",
		full: !0,
		title: d(X.cancel),
		onClick: we
	}, d("Cancel"))), b && !h && /* @__PURE__ */ e.createElement(c, {
		tone: "error",
		role: "alert"
	}, b)), E.length === 0 ? /* @__PURE__ */ e.createElement("div", { className: Y.scan }, /* @__PURE__ */ e.createElement(r, {
		tone: "muted",
		title: P
	}, m.hidden > 0 ? N : m.scannedPhotos > 0 ? d("No faces found.") : d("No faces yet.")), m.hidden > 0 && F) : /* @__PURE__ */ e.createElement(e.Fragment, null, /* @__PURE__ */ e.createElement(i, {
		value: S,
		onChange: (e) => p.setState({ search: e }),
		placeholder: d("Search people…"),
		"aria-label": d("Search people"),
		title: d(X.search)
	}), A && /* @__PURE__ */ e.createElement("div", { className: Y.chips }, /* @__PURE__ */ e.createElement(u, {
		tone: "accent",
		onRemove: () => p.setState({ mergeFrom: null }),
		removeLabel: d("Cancel merge")
	}, d("Merge {name} into…", { name: f(A) }))), /* @__PURE__ */ e.createElement(a, { ariaLabel: d("People") }, L.length > 0 && /* @__PURE__ */ e.createElement(o, {
		title: d("People"),
		count: L.length
	}, L.map(j)), R.length > 0 && /* @__PURE__ */ e.createElement(o, {
		title: d("Unnamed"),
		count: R.length
	}, R.map(j)), I.length > 0 && /* @__PURE__ */ e.createElement(o, {
		title: d("Set aside"),
		count: I.length,
		defaultOpen: !1
	}, I.map(j))), m.hidden > 0 && /* @__PURE__ */ e.createElement("div", { className: Y.scan }, /* @__PURE__ */ e.createElement(r, {
		tone: "muted",
		title: P
	}, N), F), ee.length > 0 && /* @__PURE__ */ e.createElement(n, {
		size: "sm",
		full: !0,
		onClick: () => (V().setState({ selected: [] }), K())
	}, d("Clear person filter")), k && /* @__PURE__ */ e.createElement(l, { title: d("{name}: {count} faces", {
		name: f(k),
		count: k.faces.length
	}) }, /* @__PURE__ */ e.createElement("div", { className: Y.faces }, k.faces.slice(0, 120).map((t) => {
		let r = w ? Se(w.people, t) : void 0;
		return /* @__PURE__ */ e.createElement("div", {
			className: Y.tile,
			key: `${t.photoId}:${t.index}`
		}, r && /* @__PURE__ */ e.createElement("img", {
			className: Y.tileImage,
			src: r,
			alt: ""
		}), /* @__PURE__ */ e.createElement(n, {
			variant: "ghost",
			size: "icon",
			className: Y.tileRemove,
			title: d(X.notThis),
			"aria-label": d(X.notThis),
			onClick: () => void w?.people.removeFace(t)
		}, "✕"));
	})))));
}
//#endregion
//#region src/watch.ts
var He = (e) => !!e.thumbnailUrl && !e.decodeError && !e.metadataPending, Ue = class {
	since;
	known;
	waiting = /* @__PURE__ */ new Set();
	constructor(e, t) {
		this.since = t, this.known = new Set(e);
	}
	update(e, t) {
		let n = new Map(e.map((e) => [e.id, e]));
		for (let n of e) this.known.has(n.id) || (this.known.add(n.id), t && n.dateImported >= this.since && this.waiting.add(n.id));
		t || this.waiting.clear();
		let r = [];
		for (let e of this.waiting) {
			let t = n.get(e);
			t ? He(t) && (r.push(e), this.waiting.delete(e)) : this.waiting.delete(e);
		}
		return r;
	}
}, We = "people.panel", Ge = "people.styles", Ke = "people.unnamed", qe = "people.scan", Je = 2048, Ye = 2e3, Xe = 400, Ze = 6e4, Z = null, Q = null, $ = [];
function Qe(e) {
	let t = () => e.stores.useCatalogStore.getState();
	return {
		photoIds: () => t().photos.map((e) => e.id),
		readData: (t) => e.develop.getPhotoData(S, t),
		writeData: (t, n) => e.develop.putPhotoData(S, n, t),
		frame: async (t) => {
			let n = await e.catalog.getLook(t), r = await e.develop.renderPhotoFloatFrame(t, n.params, {
				point: "mask",
				maxEdge: Je,
				paramBag: n.paramBag
			});
			return r ? {
				data: r.data,
				width: r.width,
				height: r.height
			} : null;
		},
		encodePicture: Ce,
		group: (t, n, r) => e.catalog.groupUndo(t, n, r),
		addKeywords: (e, n) => t().addKeywords(e, n),
		removeKeywords: (e, n) => t().removeKeywords(e, n),
		photosWith: (e) => t().photos.filter((t) => t.keywords.some((t) => e.includes(t))).map((e) => e.id),
		loadTable: () => N(e.settings.get(M, null)),
		saveTable: (t) => e.settings.set(M, t),
		prefs: () => k((t, n) => e.settings.get(t, n))
	};
}
function $e(e, t) {
	let n = null;
	return {
		call() {
			n && clearTimeout(n), n = setTimeout(() => (n = null, e()), t);
		},
		cancel() {
			n && clearTimeout(n), n = null;
		}
	};
}
function et(e) {
	n(e), Z?.dispose();
	let t = V(), r = te(e.network), i = new ze({ loadModels: async () => ({
		detector: await r.detector.load(),
		recognizer: await r.recognizer.load()
	}) });
	Q?.dispose();
	let a = Ne();
	Q = a;
	let o = new ue(Qe(e), i, (e) => {
		let n = new Set([
			...e.named,
			...e.unnamed,
			...e.ignored
		].map((e) => e.key)), r = t.getState().selected.filter((e) => n.has(e)), i = r.length !== t.getState().selected.length;
		t.setState({
			view: e,
			...i ? { selected: r } : {}
		}), (i || r.length) && K();
	}, void 0, a);
	Z = o, ge({
		people: o,
		models: r
	}), t.setState({ prefs: k((t, n) => e.settings.get(t, n)) }), e.registerStylesheet({
		id: Ge,
		css: Be(e.ui.tokens)
	}), e.registerSettings({
		title: "People",
		fields: O,
		component: ke,
		keywords: [
			"faces",
			"face recognition",
			"keywords",
			"names",
			"forget",
			"delete",
			"privacy",
			"remove keywords"
		]
	}), e.registerPanel({
		id: We,
		title: "People",
		component: Ve,
		defaultDock: {
			module: "library",
			direction: "left",
			order: 3,
			width: 240
		},
		modules: ["library"]
	}), e.registerThumbnailBadge({
		id: Ke,
		component: pe,
		order: 120
	}), e.registerGridMenuItem({
		id: qe,
		label: (t) => t.length === 1 ? e.i18n.t("Scan for faces") : e.i18n.t("Scan {count} photos for faces", { count: t.length }),
		order: 120,
		onClick: (e) => void G(e)
	}), K();
	let s = $e(() => void o.sync(), Xe), c = new Ue(e.stores.useCatalogStore.getState().photos.map((e) => e.id), Date.now() - Ze), l = [], u = $e(() => {
		if (t.getState().scanning) return u.call();
		let e = l.splice(0);
		e.length && G(e);
	}, Ye);
	$ = [
		s.cancel,
		u.cancel,
		e.stores.useCatalogStore.subscribe((e, n) => {
			if (e.photos === n.photos) return;
			s.call();
			let r = c.update(e.photos, t.getState().prefs.scanOnImport);
			r.length && (l.push(...r), u.call());
		}),
		e.settings.onChange((n) => {
			if (n === "people") return void o.reloadTable();
			let r = t.getState().prefs, i = k((t, n) => e.settings.get(t, n));
			t.setState({ prefs: i }), (i.threshold !== r.threshold || i.minPhotos !== r.minPhotos || i.keywordForm !== r.keywordForm) && o.regroup();
		})
	], o.sync();
}
function tt() {
	for (let e of $) e();
	$ = [], Z?.dispose(), Z = null, Q?.dispose(), Q = null, _e(), fe();
}
//#endregion
export { Ke as BADGE_ID, qe as MENU_ID, We as PANEL_ID, Ge as STYLESHEET_ID, et as activate, tt as deactivate, Qe as hostFor };

//# sourceMappingURL=index.js.map