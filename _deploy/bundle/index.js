// node_modules/hono/dist/request/constants.js
var GET_MATCH_RESULT = Symbol();
// node_modules/hono/dist/utils/buffer.js
var bufferToFormData = (arrayBuffer, contentType) => {
	return new Response(arrayBuffer, { headers: { "Content-Type": contentType.replace(/^[^;]+/, (mediaType) => mediaType.toLowerCase()) } }).formData();
};
// node_modules/hono/dist/utils/body.js
var MAX_NESTED_OBJECTS = 1e4;
var isRawRequest = (request) => "headers" in request;
var parseBody = async (request, options = Object.create(null)) => {
	const { all = false, dot = false } = options;
	const mediaType = (isRawRequest(request) ? request.headers : request.raw.headers).get("Content-Type")?.split(";")[0].trim().toLowerCase();
	if (mediaType === "multipart/form-data" || mediaType === "application/x-www-form-urlencoded") return parseFormData(request, {
		all,
		dot
	});
	return {};
};
async function parseFormData(request, options) {
	if (!isRawRequest(request) && request.bodyCache.formData) return convertFormDataToBodyData(await request.bodyCache.formData, options);
	const headers = isRawRequest(request) ? request.headers : request.raw.headers;
	const formDataPromise = bufferToFormData(await request.arrayBuffer(), headers.get("Content-Type") || "");
	if (!isRawRequest(request)) request.bodyCache.formData = formDataPromise;
	const formData = await formDataPromise;
	if (formData) return convertFormDataToBodyData(formData, options);
	return {};
}
function convertFormDataToBodyData(formData, options) {
	const form = Object.create(null);
	const nestingState = { count: 0 };
	formData.forEach((value, key) => {
		if (!(options.all || key.endsWith("[]"))) form[key] = value;
		else handleParsingAllValues(form, key, value);
	});
	if (options.dot) Object.entries(form).forEach(([key, value]) => {
		if (key.includes(".")) {
			handleParsingNestedValues(form, key, value, nestingState);
			delete form[key];
		}
	});
	return form;
}
var handleParsingAllValues = (form, key, value) => {
	if (form[key] !== void 0) {
		if (Array.isArray(form[key])) form[key].push(value);
		else form[key] = [form[key], value];
	} else if (!key.endsWith("[]")) form[key] = value;
	else form[key] = [value];
};
var handleParsingNestedValues = (form, key, value, state) => {
	if (/(?:^|\.)(?:__proto__|constructor\.prototype)\./.test(key)) return;
	let nestedForm = form;
	const keys = key.split(".", 34);
	if (keys.length > 33) throwNestingLimitExceeded();
	keys.forEach((key, index) => {
		if (index === keys.length - 1) nestedForm[key] = value;
		else {
			if (!nestedForm[key] || typeof nestedForm[key] !== "object" || Array.isArray(nestedForm[key]) || nestedForm[key] instanceof File) {
				if (state.count++ >= MAX_NESTED_OBJECTS) throwNestingLimitExceeded();
				nestedForm[key] = Object.create(null);
			}
			nestedForm = nestedForm[key];
		}
	});
};
var throwNestingLimitExceeded = () => {
	throw new Error("Nesting limit exceeded");
};
// node_modules/hono/dist/utils/url.js
var splitPath = (path) => {
	const paths = path.split("/");
	if (paths[0] === "") paths.shift();
	return paths;
};
var splitRoutingPath = (routePath) => {
	const { groups, path } = extractGroupsFromPath(routePath);
	return replaceGroupMarks(splitPath(path), groups);
};
var extractGroupsFromPath = (path) => {
	const groups = [];
	path = path.replace(/\{(?:\{[\d,]+\}|[^}])+\}/g, (match, index) => {
		const mark = `@${index}`;
		groups.push([mark, match]);
		return mark;
	});
	return {
		groups,
		path
	};
};
var replaceGroupMarks = (paths, groups) => {
	for (let i = groups.length - 1; i >= 0; i--) {
		const [mark] = groups[i];
		for (let j = paths.length - 1; j >= 0; j--) if (paths[j].includes(mark)) {
			paths[j] = paths[j].replace(mark, groups[i][1]);
			break;
		}
	}
	return paths;
};
var patternCache = {};
var getPattern = (label, next) => {
	if (label === "*") return "*";
	const match = label.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
	if (match) {
		const cacheKey = `${label}#${next}`;
		if (!patternCache[cacheKey]) {
			if (match[2]) patternCache[cacheKey] = next === "" ? [
				cacheKey,
				match[1],
				new RegExp(`^(?:${match[2]})(?=/$)`)
			] : next && next[0] !== ":" && next[0] !== "*" ? [
				cacheKey,
				match[1],
				new RegExp(`^(?:${match[2]})(?=/${next})`)
			] : [
				label,
				match[1],
				new RegExp(`^(?:${match[2]})$`)
			];
			else patternCache[cacheKey] = [
				label,
				match[1],
				true
			];
		}
		return patternCache[cacheKey];
	}
	return null;
};
var tryDecode = (str, decoder) => {
	try {
		return decoder(str);
	} catch {
		return str.replace(/(?:%[0-9A-Fa-f]{2})+/g, (match) => {
			try {
				return decoder(match);
			} catch {
				return match;
			}
		});
	}
};
var decodeURIWithPreservedPercent = (value) => decodeURI(value.includes("%25") ? value.replace(/%25/g, "%2525") : value);
var getPath = (request) => {
	const url = request.url;
	const start = url.charCodeAt(0) === 47 ? 0 : url.indexOf("/", url.indexOf(":") + 4);
	let i = start;
	for (; i < url.length; i++) {
		const charCode = url.charCodeAt(i);
		if (charCode === 37) {
			const queryIndex = url.indexOf("?", i);
			const hashIndex = url.indexOf("#", i);
			const end = queryIndex === -1 ? hashIndex === -1 ? void 0 : hashIndex : hashIndex === -1 ? queryIndex : Math.min(queryIndex, hashIndex);
			const path = url.slice(start, end);
			const decoded = tryDecode(path, decodeURIWithPreservedPercent);
			if (/%(?![0-9A-Fa-f]{2})/.test(path)) {
				const rewritten = new URL("http://localhost");
				rewritten.pathname = decoded.replace(/[\\\t\n\r]/g, encodeURIComponent);
				if (tryDecode(rewritten.pathname, decodeURIWithPreservedPercent) !== decoded) return tryDecode(path.replace(/%(?![0-9A-Fa-f]{2})/g, "%25"), decodeURIWithPreservedPercent);
			}
			return decoded;
		} else if (charCode === 63 || charCode === 35) break;
	}
	return url.slice(start, i);
};
var getPathNoStrict = (request) => {
	const result = getPath(request);
	return result.length > 1 && result.at(-1) === "/" ? result.slice(0, -1) : result;
};
var mergePath = (base, sub, ...rest) => {
	if (rest.length) sub = mergePath(sub, ...rest);
	return `${base?.[0] === "/" ? "" : "/"}${base}${sub === "/" ? "" : `${base?.at(-1) === "/" ? "" : "/"}${sub?.[0] === "/" ? sub.slice(1) : sub}`}`;
};
var tryDecodeURIComponent = (str) => str.indexOf("%") !== -1 ? tryDecode(str, decodeURIComponent_) : str;
var _decodeURI = (value) => {
	if (value.indexOf("+") !== -1) value = value.replace(/\+/g, " ");
	return tryDecodeURIComponent(value);
};
var _getQueryParam = (url, key, multiple) => {
	const hashIndex = url.indexOf("#", 8);
	if (hashIndex !== -1) url = url.slice(0, hashIndex);
	let encoded;
	if (!multiple && key && !/[%+&=]/.test(key)) {
		const queryIndex = url.indexOf("?", 8);
		let keyIndex = queryIndex;
		if (keyIndex === -1) return;
		if (!url.startsWith(key, keyIndex + 1)) keyIndex = url.indexOf(`&${key}`, keyIndex + 1);
		while (keyIndex !== -1) {
			const trailingKeyCode = url.charCodeAt(keyIndex + key.length + 1);
			if (trailingKeyCode === 61 || trailingKeyCode === 38 || isNaN(trailingKeyCode)) {
				if (keyIndex > queryIndex && /(?:^|&)[^=&]*[%+]/.test(url.slice(queryIndex + 1, keyIndex))) break;
				if (trailingKeyCode === 61) {
					const valueIndex = keyIndex + key.length + 2;
					const endIndex = url.indexOf("&", valueIndex);
					return _decodeURI(url.slice(valueIndex, endIndex === -1 ? void 0 : endIndex));
				}
				return "";
			}
			keyIndex = url.indexOf(`&${key}`, keyIndex + 1);
		}
		encoded = /[%+]/.test(url);
		if (!encoded) return;
	}
	const results = Object.create(null);
	encoded ??= /[%+]/.test(url);
	let keyIndex = url.indexOf("?", 8);
	while (keyIndex !== -1) {
		const nextKeyIndex = url.indexOf("&", keyIndex + 1);
		let valueIndex = url.indexOf("=", keyIndex);
		if (valueIndex > nextKeyIndex && nextKeyIndex !== -1) valueIndex = -1;
		let name = url.slice(keyIndex + 1, valueIndex === -1 ? nextKeyIndex === -1 ? void 0 : nextKeyIndex : valueIndex);
		if (encoded) name = _decodeURI(name);
		keyIndex = nextKeyIndex;
		if (name === "") continue;
		let value;
		if (valueIndex === -1) value = "";
		else {
			value = url.slice(valueIndex + 1, nextKeyIndex === -1 ? void 0 : nextKeyIndex);
			if (encoded) value = _decodeURI(value);
		}
		if (multiple) {
			if (!(results[name] && Array.isArray(results[name]))) results[name] = [];
			results[name].push(value);
		} else results[name] ??= value;
	}
	return key ? results[key] : results;
};
var getQueryParam = _getQueryParam;
var getQueryParams = (url, key) => {
	return _getQueryParam(url, key, true);
};
var decodeURIComponent_ = decodeURIComponent;
// node_modules/hono/dist/request.js
var utf8TextRegex = /^(?:text\/|application\/(?:[\w.-]+\+)?json|application\/x-www-form-urlencoded)(?!.*charset=(?!utf-?8\b))/i;
var HonoRequest = class {
	raw;
	#validatedData;
	#matchResult;
	routeIndex = 0;
	path;
	bodyCache = {};
	constructor(request, path = "/", matchResult = [[]]) {
		this.raw = request;
		this.path = path;
		this.#matchResult = matchResult;
	}
	param(key) {
		return key ? this.#getDecodedParam(key) : this.#getAllDecodedParams();
	}
	#getDecodedParam(key) {
		const paramKey = this.#matchResult[0][this.routeIndex]?.[1][key];
		const param = this.#getParamValue(paramKey);
		return param && tryDecodeURIComponent(param);
	}
	#getAllDecodedParams() {
		const decoded = {};
		const keys = Object.keys(this.#matchResult[0][this.routeIndex]?.[1] ?? {});
		for (const key of keys) {
			const value = this.#getParamValue(this.#matchResult[0][this.routeIndex][1][key]);
			if (value !== void 0) decoded[key] = tryDecodeURIComponent(value);
		}
		return decoded;
	}
	#getParamValue(paramKey) {
		return this.#matchResult[1] ? this.#matchResult[1][paramKey] : paramKey;
	}
	query(key) {
		return getQueryParam(this.url, key);
	}
	queries(key) {
		return getQueryParams(this.url, key);
	}
	header(name) {
		if (name) return this.raw.headers.get(name) ?? void 0;
		const headerData = Object.create(null);
		this.raw.headers.forEach((value, key) => {
			headerData[key] = value;
		});
		return headerData;
	}
	async parseBody(options) {
		return parseBody(this, options);
	}
	#cachedBody = (key) => {
		const { bodyCache, raw } = this;
		const cached = bodyCache[key];
		if (cached) return cached;
		const contentType = raw.headers.get("content-type");
		if (key === "text") return bodyCache.text ??= !bodyCache.arrayBuffer && contentType && utf8TextRegex.test(contentType) ? raw.text() : this.#cachedBody("arrayBuffer").then((buffer) => new TextDecoder().decode(buffer));
		const bytes = bodyCache.arrayBuffer ??= bodyCache.text ? bodyCache.text.then((text) => new TextEncoder().encode(text).buffer) : raw.arrayBuffer();
		if (key === "arrayBuffer") return bytes;
		return bodyCache[key] ??= bytes.then((buffer) => new Response(buffer, { headers: contentType ? { "Content-Type": contentType } : void 0 })[key]());
	};
	json() {
		return this.#cachedBody("text").then((text) => JSON.parse(text));
	}
	text() {
		return this.#cachedBody("text");
	}
	arrayBuffer() {
		return this.#cachedBody("arrayBuffer");
	}
	bytes() {
		return this.#cachedBody("arrayBuffer").then((buffer) => new Uint8Array(buffer));
	}
	blob() {
		return this.#cachedBody("blob");
	}
	formData() {
		return this.#cachedBody("formData");
	}
	addValidatedData(target, data) {
		(this.#validatedData ??= {})[target] = data;
	}
	valid(target) {
		return this.#validatedData?.[target];
	}
	get url() {
		return this.raw.url;
	}
	get method() {
		return this.raw.method;
	}
	get [GET_MATCH_RESULT]() {
		return this.#matchResult;
	}
};
// node_modules/hono/dist/utils/html.js
var HtmlEscapedCallbackPhase = {
	Stringify: 1,
	BeforeStream: 2,
	Stream: 3
};
var raw = (value, callbacks) => {
	const escapedString = new String(value);
	escapedString.isEscaped = true;
	escapedString.callbacks = callbacks;
	return escapedString;
};
var resolveCallback = async (str, phase, preserveCallbacks, context, buffer) => {
	if (typeof str === "object" && !(str instanceof String)) {
		if (!(str instanceof Promise)) str = str.toString();
		if (str instanceof Promise) str = await str;
	}
	const callbacks = str.callbacks;
	if (!callbacks?.length) return Promise.resolve(str);
	if (buffer) buffer[0] += str;
	else buffer = [str];
	const resStr = Promise.all(callbacks.map((c) => c({
		phase,
		buffer,
		context
	}))).then((res) => Promise.all(res.filter(Boolean).map((str) => resolveCallback(str, phase, false, context, buffer))).then(() => buffer[0]));
	if (preserveCallbacks) return raw(await resStr, callbacks);
	else return resStr;
};
// node_modules/hono/dist/context.js
var TEXT_PLAIN = "text/plain; charset=UTF-8";
var setDefaultContentType = (contentType, headers) => {
	return {
		"Content-Type": contentType,
		...headers
	};
};
var createResponseInstance = (body, init) => new Response(body, init);
var Context = class {
	#rawRequest;
	#req;
	errorHandler;
	env = {};
	#var;
	finalized = false;
	error;
	#status;
	#executionCtx;
	#res;
	#layout;
	#renderer;
	#notFoundHandler;
	#preparedHeaders;
	#matchResult;
	#path;
	constructor(req, options) {
		this.#rawRequest = req;
		if (options) {
			this.#executionCtx = options.executionCtx;
			this.env = options.env;
			this.#notFoundHandler = options.notFoundHandler;
			this.errorHandler = options.errorHandler;
			this.#path = options.path;
			this.#matchResult = options.matchResult;
		}
	}
	get req() {
		this.#req ??= new HonoRequest(this.#rawRequest, this.#path, this.#matchResult);
		return this.#req;
	}
	get event() {
		if (this.#executionCtx && "respondWith" in this.#executionCtx) return this.#executionCtx;
		else throw Error("This context has no FetchEvent");
	}
	get executionCtx() {
		if (this.#executionCtx) return this.#executionCtx;
		else throw Error("This context has no ExecutionContext");
	}
	get res() {
		return this.#res ||= createResponseInstance(null, { headers: this.#preparedHeaders ??= new Headers() });
	}
	set res(_res) {
		if (this.#res && _res) {
			_res = createResponseInstance(_res.body, _res);
			for (const [k, v] of this.#res.headers.entries()) {
				if (k === "content-type") continue;
				if (k === "set-cookie") {
					const cookies = this.#res.headers.getSetCookie();
					_res.headers.delete("set-cookie");
					for (const cookie of cookies) _res.headers.append("set-cookie", cookie);
				} else _res.headers.set(k, v);
			}
		}
		this.#res = _res;
		this.finalized = true;
	}
	get render() {
		return (...args) => {
			this.#renderer ??= (content) => this.html(content);
			return this.#renderer(...args);
		};
	}
	get setLayout() {
		return (layout) => this.#layout = layout;
	}
	get getLayout() {
		return () => this.#layout;
	}
	get setRenderer() {
		return (renderer) => {
			this.#renderer = renderer;
		};
	}
	get header() {
		return (name, value, options) => {
			if (this.finalized && !this.#res.bodyUsed) this.#res = createResponseInstance(this.#res.body, this.#res);
			const headers = this.#res ? this.#res.headers : this.#preparedHeaders ??= new Headers();
			if (value === void 0) headers.delete(name);
			else if (options?.append) headers.append(name, value);
			else headers.set(name, value);
		};
	}
	get status() {
		return (status) => {
			this.#status = status;
		};
	}
	get set() {
		return (key, value) => {
			this.#var ??= /* @__PURE__ */ new Map();
			this.#var.set(key, value);
		};
	}
	get get() {
		return (key) => {
			return this.#var ? this.#var.get(key) : void 0;
		};
	}
	get var() {
		if (!this.#var) return {};
		return Object.fromEntries(this.#var);
	}
	#newResponse(data, arg, headers) {
		let responseHeaders = this.#res ? new Headers(this.#res.headers) : this.#preparedHeaders;
		if (typeof arg === "object" && arg.headers) {
			responseHeaders ??= new Headers();
			for (const [key, value] of new Headers(arg.headers)) if (key === "set-cookie") responseHeaders.append(key, value);
			else responseHeaders.set(key, value);
		}
		if (headers) {
			if (!responseHeaders) {
				let count = 0;
				for (const k in headers) if (++count > 1 || typeof headers[k] !== "string") {
					responseHeaders = new Headers();
					break;
				}
			}
			if (responseHeaders) for (const k in headers) {
				const v = headers[k];
				if (typeof v === "string") responseHeaders.set(k, v);
				else {
					responseHeaders.delete(k);
					for (const v2 of v) responseHeaders.append(k, v2);
				}
			}
		}
		return createResponseInstance(data, {
			status: typeof arg === "number" ? arg : arg?.status ?? this.#status,
			headers: responseHeaders ?? headers
		});
	}
	get newResponse() {
		return (...args) => this.#newResponse(...args);
	}
	get body() {
		return (data, arg, headers) => this.#newResponse(data, arg, headers);
	}
	get text() {
		return (text, arg, headers) => {
			return !this.#preparedHeaders && !this.#status && !arg && !headers && !this.finalized ? new Response(text) : this.#newResponse(text, arg, setDefaultContentType(TEXT_PLAIN, headers));
		};
	}
	get json() {
		return (object, arg, headers) => {
			const body = JSON.stringify(object);
			if (body === void 0) throw new TypeError("Value is not JSON serializable");
			return this.#newResponse(body, arg, setDefaultContentType("application/json", headers));
		};
	}
	get html() {
		return (html, arg, headers) => {
			const res = (html) => this.#newResponse(html, arg, setDefaultContentType("text/html; charset=UTF-8", headers));
			return typeof html === "object" ? resolveCallback(html, HtmlEscapedCallbackPhase.Stringify, false, {}).then(res) : res(html);
		};
	}
	get redirect() {
		return (location, status) => {
			const locationString = String(location);
			this.header("Location", !/[^\x00-\xFF]/.test(locationString) ? locationString : encodeURI(locationString));
			return this.newResponse(null, status ?? 302);
		};
	}
	get notFound() {
		return () => {
			this.#notFoundHandler ??= () => createResponseInstance();
			return this.#notFoundHandler(this);
		};
	}
};
// node_modules/hono/dist/compose.js
var toError = (err) => err instanceof Error ? err : new Error(typeof err === "string" ? err : void 0, { cause: err });
var compose = (middleware, onError, onNotFound) => {
	return (context, next) => {
		let index = -1;
		return dispatch(0);
		async function dispatch(i) {
			if (i <= index) throw new Error("next() called multiple times");
			index = i;
			let res;
			let isError = false;
			let handler;
			if (middleware[i]) {
				handler = middleware[i][0][0];
				context.req.routeIndex = i;
			} else handler = i === middleware.length && next || void 0;
			if (handler) try {
				res = await handler(context, () => {
					const routeIndex = context.req.routeIndex;
					return dispatch(i + 1).finally(() => context.req.routeIndex = routeIndex);
				});
			} catch (err) {
				if (onError) {
					const error = toError(err);
					context.error = error;
					res = await onError(error, context);
					isError = true;
				} else throw err;
			}
			else if (context.finalized === false && onNotFound) res = await onNotFound(context);
			if (res && (context.finalized === false || isError)) context.res = res;
			return context;
		}
	};
};
// node_modules/hono/dist/router.js
var METHODS = [
	"get",
	"post",
	"put",
	"delete",
	"options",
	"patch",
	"query"
];
var MESSAGE_MATCHER_IS_ALREADY_BUILT = "Can not add a route since the matcher is already built.";
var UnsupportedPathError = class extends Error {};
// node_modules/hono/dist/utils/constants.js
var COMPOSED_HANDLER = "__COMPOSED_HANDLER";
var HANDLER_PARTS = Symbol.for("hono.handlerParts");
// node_modules/hono/dist/hono-base.js
var notFoundHandler = (c) => {
	return c.text("404 Not Found", 404);
};
var errorHandler = (err, c) => {
	if ("getResponse" in err) {
		const res = err.getResponse();
		return c.newResponse(res.body, res);
	}
	console.error(err);
	return c.text("Internal Server Error", 500);
};
var Hono$1 = class Hono {
	get;
	post;
	put;
	delete;
	options;
	patch;
	query;
	all;
	on;
	use;
	router;
	getPath;
	_basePath = "/";
	#path = "/";
	routes = [];
	constructor(options = {}) {
		[...METHODS, "all"].forEach((method) => {
			this[method] = (args1, ...args) => {
				const methodName = method.toUpperCase();
				if (typeof args1 === "string") this.#path = args1;
				else this.#addRoute(methodName, this.#path, args1);
				args.forEach((handler) => {
					this.#addRoute(methodName, this.#path, handler);
				});
				return this;
			};
		});
		this.on = (method, path, ...handlers) => {
			for (const p of [path].flat()) {
				this.#path = p;
				for (const m of [method].flat()) {
					const methodName = m.toUpperCase();
					for (const handler of handlers) this.#addRoute(methodName, this.#path, handler);
				}
			}
			return this;
		};
		this.use = (arg1, ...handlers) => {
			if (typeof arg1 === "string") this.#path = arg1;
			else {
				this.#path = "*";
				handlers.unshift(arg1);
			}
			handlers.forEach((handler) => {
				this.#addRoute("ALL", this.#path, handler);
			});
			return this;
		};
		const { strict, ...optionsWithoutStrict } = options;
		Object.assign(this, optionsWithoutStrict);
		this.getPath = strict ?? true ? options.getPath ?? getPath : getPathNoStrict;
	}
	#clone() {
		const clone = new Hono({
			router: this.router,
			getPath: this.getPath
		});
		clone.errorHandler = this.errorHandler;
		clone.#notFoundHandler = this.#notFoundHandler;
		clone.routes = this.routes;
		return clone;
	}
	#notFoundHandler = notFoundHandler;
	errorHandler = errorHandler;
	route(path, app) {
		const subApp = this.basePath(path);
		app.routes.map((r) => {
			let handler;
			if (app.errorHandler === errorHandler) handler = r.handler;
			else {
				handler = async (c, next) => {
					const writable = c;
					const outer = c.errorHandler;
					writable.errorHandler = app.errorHandler;
					try {
						return (await compose([], app.errorHandler)(c, () => r.handler(c, next))).res;
					} finally {
						writable.errorHandler = outer;
					}
				};
				handler[COMPOSED_HANDLER] = r.handler;
			}
			subApp.#addRoute(r.method, r.path, handler, r.basePath);
		});
		return this;
	}
	basePath(path) {
		const subApp = this.#clone();
		subApp._basePath = mergePath(this._basePath, path);
		return subApp;
	}
	onError = (handler) => {
		this.errorHandler = handler;
		return this;
	};
	notFound = (handler) => {
		this.#notFoundHandler = handler;
		return this;
	};
	#addRoute(method, path, handler, baseRoutePath) {
		const parts = handler[HANDLER_PARTS];
		if (parts) {
			parts.forEach((part) => this.#addRoute(method, path, part, baseRoutePath));
			return;
		}
		path = mergePath(this._basePath, path);
		const r = {
			basePath: baseRoutePath !== void 0 ? mergePath(this._basePath, baseRoutePath) : this._basePath,
			path,
			method,
			handler
		};
		this.router.add(method, path, [handler, r]);
		this.routes.push(r);
	}
	#handleError(err, c) {
		const error = toError(err);
		c.error = error;
		return this.errorHandler(error, c);
	}
	#dispatch(request, executionCtx, env, method) {
		if (method === "HEAD") return (async () => new Response(null, await this.#dispatch(request, executionCtx, env, "GET")))();
		const path = this.getPath(request, { env });
		const matchResult = this.router.match(method, path);
		const c = new Context(request, {
			path,
			matchResult,
			env,
			executionCtx,
			notFoundHandler: this.#notFoundHandler,
			errorHandler: this.errorHandler
		});
		if (matchResult[0].length === 1) {
			let res;
			try {
				res = matchResult[0][0][0][0](c, async () => {
					c.res = await this.#notFoundHandler(c);
				});
			} catch (err) {
				return this.#handleError(err, c);
			}
			return res instanceof Promise ? res.then((resolved) => resolved || (c.finalized ? c.res : this.#notFoundHandler(c))).catch((err) => this.#handleError(err, c)) : res ?? this.#notFoundHandler(c);
		}
		const composed = compose(matchResult[0], this.errorHandler, this.#notFoundHandler);
		return (async () => {
			try {
				const context = await composed(c);
				if (!context.finalized) throw new Error("Context is not finalized. Did you forget to return a Response object or `await next()`?");
				return context.res;
			} catch (err) {
				return this.#handleError(err, c);
			}
		})();
	}
	fetch = (request, ...rest) => {
		return this.#dispatch(request, rest[1], rest[0], request.method);
	};
	request = (input, requestInit, Env, executionCtx) => {
		if (input instanceof Request) return this.fetch(requestInit ? new Request(input, requestInit) : input, Env, executionCtx);
		input = input.toString();
		return this.fetch(new Request(/^https?:\/\//.test(input) ? input : `http://localhost${mergePath("/", input)}`, requestInit), Env, executionCtx);
	};
};
// node_modules/hono/dist/router/utils.js
var createNullObject = () => Object.create(null);
var hasProtoParam = (path) => /\/:__proto__(?!\w)/.test(path);
var checkOptionalParameter = (path) => {
	if (path.charCodeAt(path.length - 1) !== 63 || !path.includes(":")) return null;
	const segments = path.split("/");
	const results = [];
	let basePath = "";
	segments.forEach((segment) => {
		if (segment !== "" && !/\:/.test(segment)) basePath += "/" + segment;
		else if (/\:/.test(segment)) {
			if (segment.charCodeAt(segment.length - 1) === 63) {
				if (basePath.endsWith("*")) throw new UnsupportedPathError(path);
				if (results.length === 0 && basePath === "") results.push("/");
				else results.push(basePath);
				const optionalSegment = segment.slice(0, -1);
				basePath += "/" + optionalSegment;
				results.push(basePath);
			} else basePath += "/" + segment;
		}
	});
	return results.filter((v, i, a) => a.indexOf(v) === i);
};
// node_modules/hono/dist/router/reg-exp-router/matcher.js
var emptyParam = [];
function match(method, path) {
	const matchers = this.buildAllMatchers();
	const match = ((method, path) => {
		const matcher = matchers[method] || matchers["ALL"];
		const staticMatch = matcher[2][path];
		if (staticMatch) return staticMatch;
		const match = path.match(matcher[0]);
		if (!match) return [[], emptyParam];
		const index = match.indexOf("", 1);
		return [matcher[1][index], match];
	});
	this.match = match;
	return match(method, path);
}
// node_modules/hono/dist/router/reg-exp-router/node.js
var LABEL_REG_EXP_STR = "[^/]+";
var ONLY_WILDCARD_REG_EXP_STR = "[^]*";
var PREFIXED_WILDCARD_REG_EXP_STR = "[^/]*";
var TAIL_WILDCARD_REG_EXP_STR = "(?:|/[^]*)";
var PATH_ERROR = Symbol();
var regExpMetaChars = /* @__PURE__ */ new Set(".\\+*[^]$()");
function compareKey(a, b) {
	if (a.length === 1) return b.length === 1 ? a < b ? -1 : 1 : -1;
	if (b.length === 1) return 1;
	if (a === "[^]*" || a === "(?:|/[^]*)") return b === "[^]*" ? -1 : 1;
	else if (b === "[^]*" || b === "(?:|/[^]*)") return -1;
	if (a === "[^/]+") return 1;
	else if (b === "[^/]+") return -1;
	return a.length === b.length ? a < b ? -1 : 1 : b.length - a.length;
}
var Node$1 = class Node {
	#index;
	#varIndex;
	#children = createNullObject();
	insert(tokens, index, paramMap, context, keys) {
		let node = this;
		for (let i = 0, len = tokens.length; i < len; i++) {
			const token = tokens[i];
			const pattern = token.length === 1 ? token === "*" ? i === len - 1 ? [
				"",
				"",
				ONLY_WILDCARD_REG_EXP_STR
			] : tokens[i + 1][0] !== "/" ? null : tokens[i - 1] === "/" ? [
				"",
				"",
				LABEL_REG_EXP_STR
			] : [
				"",
				"",
				PREFIXED_WILDCARD_REG_EXP_STR
			] : null : token === "/*" ? [
				"",
				"",
				TAIL_WILDCARD_REG_EXP_STR
			] : token.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
			let nextNode;
			if (pattern) {
				const name = pattern[1];
				let regexpStr = pattern[2] || "[^/]+";
				if (name && pattern[2]) {
					if (regexpStr.startsWith("^")) throw PATH_ERROR;
					if (new RegExp(regexpStr).test("")) throw PATH_ERROR;
					regexpStr = regexpStr.replace(/^\((?!\?)(?=[^)]+\)$)/, "(?:");
					if (/\((?!\?:)/.test(regexpStr)) throw PATH_ERROR;
					if (regexpStr.length === 1 && regExpMetaChars.has(regexpStr)) throw PATH_ERROR;
				}
				keys.push(regexpStr);
				nextNode = node.#children[regexpStr];
				if (!nextNode) {
					if (regexpStr !== "[^]*" && (regexpStr !== "(?:|/[^]*)" || node.#children["[^/]*"])) {
						for (const k in node.#children) if ((regexpStr.length > 1 || k.length > 1) && k !== "[^]*" && (k !== "(?:|/[^]*)" || regexpStr === "[^/]*")) throw PATH_ERROR;
					}
					nextNode = node.#children[regexpStr] = new Node();
				}
				if (name !== "") {
					nextNode.#varIndex ??= context.varIndex++;
					paramMap.push([name, nextNode.#varIndex]);
				}
			} else {
				keys.push(token);
				nextNode = node.#children[token];
				if (!nextNode) {
					for (const k in node.#children) if (k.length > 1 && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
					nextNode = node.#children[token] = new Node();
				}
			}
			node = nextNode;
		}
		if (node.#index !== void 0) throw PATH_ERROR;
		node.#index = index;
	}
	buildRegExpStr() {
		const strList = Object.keys(this.#children).sort(compareKey).map((k) => {
			const c = this.#children[k];
			const childStr = c.buildRegExpStr();
			return childStr === "" ? "" : (typeof c.#varIndex === "number" ? `(${k})@${c.#varIndex}` : regExpMetaChars.has(k) ? `\\${k}` : k) + childStr;
		}).filter(Boolean);
		if (typeof this.#index === "number" && this.#index !== -1) strList.unshift(`#${this.#index}`);
		if (strList.length === 0) return "";
		if (strList.length === 1) return strList[0];
		return "(?:" + strList.join("|") + ")";
	}
};
// node_modules/hono/dist/router/reg-exp-router/trie.js
var Trie = class {
	#context = { varIndex: 0 };
	#root = new Node$1();
	#index = 0;
	paths = createNullObject();
	insert(path, isStatic) {
		const keys = [];
		if (isStatic) {
			this.#root.insert(path.split(""), -1, [], this.#context, keys);
			this.paths[path] = [
				-1,
				[],
				keys
			];
			return;
		}
		const paramAssoc = [];
		const groups = [];
		let markedPath = path;
		for (let i = 0;;) {
			let replaced = false;
			markedPath = markedPath.replace(/\{(?:\{[\d,]+\}|[^}])+\}/g, (m) => {
				const mark = `@\\${i}`;
				groups[i] = [mark, m];
				i++;
				replaced = true;
				return mark;
			});
			if (!replaced) break;
		}
		const tokens = markedPath.match(/(?::[^\/]+)|(?:\/\*$)|./gs) || [];
		for (let i = groups.length - 1; i >= 0; i--) {
			const [mark] = groups[i];
			for (let j = tokens.length - 1; j >= 0; j--) if (tokens[j].indexOf(mark) !== -1) {
				tokens[j] = tokens[j].replace(mark, groups[i][1]);
				break;
			}
		}
		this.#root.insert(tokens, this.#index, paramAssoc, this.#context, keys);
		this.paths[path] = [
			this.#index++,
			paramAssoc,
			keys
		];
	}
	buildRegExp() {
		let regexp = this.#root.buildRegExpStr();
		if (regexp === "") return [
			/^$/,
			[],
			[]
		];
		let captureIndex = 0;
		const indexReplacementMap = [];
		const paramReplacementMap = [];
		regexp = regexp.replace(/#(\d+)|@(\d+)|\.\*\$/g, (_, handlerIndex, paramIndex) => {
			if (handlerIndex !== void 0) {
				indexReplacementMap[++captureIndex] = Number(handlerIndex);
				return "$()";
			}
			if (paramIndex !== void 0) {
				paramReplacementMap[Number(paramIndex)] = ++captureIndex;
				return "";
			}
			return "";
		});
		return [
			new RegExp(`^${regexp}`),
			indexReplacementMap,
			paramReplacementMap
		];
	}
};
// node_modules/hono/dist/router/reg-exp-router/router.js
function endsWithWildcard(keys) {
	const tail = keys[keys.length - 1];
	return tail === "[^]*" || tail === "(?:|/[^]*)";
}
function covers(wildcard, target) {
	const last = wildcard.length - 1;
	for (let i = 0; i < last; i++) if (wildcard[i] !== target[i]) return i === last - 1 && wildcard[i] === "[^/]*" && target.length === i;
	return wildcard[last] === "[^]*" || target.length === last || target[last] === "/";
}
var RegExpRouter = class {
	name = "RegExpRouter";
	#handlers;
	#tries;
	constructor() {
		this.#handlers = { ["ALL"]: [] };
		this.#tries = { ["ALL"]: new Trie() };
	}
	#insertPath(method, path) {
		try {
			this.#tries[method].insert(path, !/\*|\/:/.test(path));
		} catch (e) {
			throw e === PATH_ERROR ? new UnsupportedPathError(path) : e;
		}
	}
	add(method, path, handler) {
		const handlers = this.#handlers;
		if (!handlers) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
		if (hasProtoParam(path)) throw new UnsupportedPathError(path);
		const tries = this.#tries;
		if (!handlers[method]) {
			tries[method] = new Trie();
			handlers[method] = [...handlers["ALL"]];
			for (const p in tries["ALL"].paths) this.#insertPath(method, p);
		}
		if (path === "/*") path = "*";
		const methods = method === "ALL" ? Object.keys(handlers) : [method];
		const paths = checkOptionalParameter(path) || [path];
		for (const path of paths) for (const m of methods) {
			if (!tries[m].paths[path]) this.#insertPath(m, path);
			handlers[m].push([handler, path]);
		}
	}
	match = match;
	buildAllMatchers() {
		const matchers = createNullObject();
		for (const method of Object.keys(this.#handlers)) matchers[method] = this.#buildMatcher(method);
		this.#handlers = this.#tries = void 0;
		return matchers;
	}
	#buildMatcher(method) {
		const handlers = this.#handlers[method];
		const trie = this.#tries[method];
		const staticMap = createNullObject();
		const handlerData = [];
		const [regexp, indexReplacementMap, paramReplacementMap] = trie.buildRegExp();
		const own = createNullObject();
		const entries = handlers.map(([h, p], i) => {
			(own[p] ??= []).push(i);
			return [h, trie.paths[p][1].reduceRight((map, [key, varIndex]) => {
				map[key] = paramReplacementMap[varIndex];
				return map;
			}, createNullObject())];
		});
		const wildcards = Object.keys(own).filter((p) => endsWithWildcard(trie.paths[p][2]));
		for (const path in trie.paths) {
			const [index, , keys] = trie.paths[path];
			const indexes = [...own[path]];
			for (const p of wildcards) if (p !== path && covers(trie.paths[p][2], keys)) indexes.push(...own[p]);
			const data = indexes.sort((a, b) => a - b).map((i) => entries[i]);
			if (index === -1) {
				const last = Math.max(-1, ...data.flatMap(([, map]) => Object.values(map)));
				staticMap[path] = [data, last === -1 ? emptyParam : path.match(regexp).slice(0, last + 1)];
			} else handlerData[index] = data;
		}
		return [
			regexp,
			indexReplacementMap.map((i) => handlerData[i]),
			staticMap
		];
	}
};
// node_modules/hono/dist/router/smart-router/router.js
var SmartRouter = class {
	name = "SmartRouter";
	#routers = [];
	#routes = [];
	constructor(init) {
		this.#routers = init.routers;
	}
	add(method, path, handler) {
		if (!this.#routes) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
		this.#routes.push([
			method,
			path,
			handler
		]);
	}
	match(method, path) {
		if (!this.#routes) throw new Error("Fatal error");
		const routers = this.#routers;
		const routes = this.#routes;
		const len = routers.length;
		let i = 0;
		let res;
		for (; i < len; i++) {
			const router = routers[i];
			try {
				for (let i = 0, len = routes.length; i < len; i++) router.add(...routes[i]);
				res = router.match(method, path);
			} catch (e) {
				if (e instanceof UnsupportedPathError) continue;
				throw e;
			}
			this.match = router.match.bind(router);
			this.#routers = [router];
			this.#routes = void 0;
			break;
		}
		if (i === len) throw new Error("Fatal error");
		this.name = `SmartRouter + ${this.activeRouter.name}`;
		return res;
	}
	get activeRouter() {
		if (this.#routes || this.#routers.length !== 1) throw new Error("No active router has been determined yet.");
		return this.#routers[0];
	}
};
// node_modules/hono/dist/router/trie-router/node.js
var emptyParams = createNullObject();
var order = 0;
var Node = class Node {
	#methods = [];
	#children = createNullObject();
	#patterns = [];
	#pattern;
	#params = emptyParams;
	insert(method, path, handler) {
		let curNode = this;
		const parts = splitRoutingPath(path);
		const possibleKeys = /* @__PURE__ */ new Set();
		let i = 0;
		for (const p of parts) {
			const pattern = getPattern(p, parts[++i]) || (p && p.indexOf("*") === p.length - 1 ? p : null);
			const isParam = Array.isArray(pattern);
			const key = isParam ? pattern[0] : pattern || p;
			const child = curNode.#children[key] ||= new Node();
			if (pattern && !child.#pattern) {
				child.#pattern = pattern;
				curNode.#patterns.push(child);
			}
			curNode = child;
			if (isParam) possibleKeys.add(pattern[1]);
		}
		const methodMap = createNullObject();
		methodMap[method] = {
			handler,
			possibleKeys: [...possibleKeys],
			score: ++order
		};
		curNode.#methods.push(methodMap);
	}
	#pushHandlerSets(handlerSets, node, method, nodeParams, params) {
		for (let i = 0, len = node.#methods.length; i < len; i++) {
			const m = node.#methods[i];
			const handlerSet = m[method] || m["ALL"];
			if (handlerSet) {
				handlerSet.params = createNullObject();
				handlerSets.push(handlerSet);
				for (let i = 0, len = handlerSet.possibleKeys.length; i < len; i++) {
					const key = handlerSet.possibleKeys[i];
					handlerSet.params[key] = params?.[key] && !i ? params[key] : nodeParams[key] ?? params?.[key];
				}
			}
		}
	}
	search(method, path) {
		const handlerSets = [];
		this.#params = emptyParams;
		let curNodes = [this];
		const parts = splitPath(path);
		const curNodesQueue = [];
		const len = parts.length;
		let partOffsets = null;
		for (let i = 0; i < len; i++) {
			const part = parts[i];
			const isLast = i === len - 1;
			const tempNodes = [];
			for (let j = 0, len2 = curNodes.length; j < len2; j++) {
				const node = curNodes[j];
				const nextNode = node.#children[part];
				if (nextNode && nextNode.#pattern === void 0) {
					nextNode.#params = node.#params;
					if (isLast) {
						if (nextNode.#children["*"]) this.#pushHandlerSets(handlerSets, nextNode.#children["*"], method, node.#params);
						this.#pushHandlerSets(handlerSets, nextNode, method, node.#params);
					} else tempNodes.push(nextNode);
				}
				for (const child of node.#patterns) {
					const pattern = child.#pattern;
					const params = node.#params === emptyParams ? {} : { ...node.#params };
					if (typeof pattern === "string") {
						if (pattern === "*" || part.startsWith(pattern.slice(0, -1))) {
							this.#pushHandlerSets(handlerSets, child, method, node.#params);
							if (pattern !== "*" || part !== "") {
								if (isLast && child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, node.#params);
								child.#params = params;
								tempNodes.push(child);
							}
						}
						continue;
					}
					const [, name, matcher] = pattern;
					if (!part && matcher === true) continue;
					if (matcher !== true) {
						if (!partOffsets) {
							partOffsets = [];
							let offset = path[0] === "/" ? 1 : 0;
							for (let p = 0; p < len; p++) {
								partOffsets[p] = offset;
								offset += parts[p].length + 1;
							}
						}
						const restPathString = path.slice(partOffsets[i]);
						const m = matcher.exec(restPathString);
						if (m) {
							if (!Object.hasOwn(params, name)) params[name] = m[0];
							this.#pushHandlerSets(handlerSets, child, method, node.#params, params);
							if (m[0].length === restPathString.length && child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, node.#params, params);
							for (const _ in child.#children) {
								child.#params = params;
								const componentCount = m[0].match(/\//g)?.length ?? 0;
								(curNodesQueue[componentCount] ||= []).push(child);
								break;
							}
							continue;
						}
					}
					if (matcher === true || matcher.test(part)) {
						if (!Object.hasOwn(params, name)) params[name] = part;
						if (isLast) {
							this.#pushHandlerSets(handlerSets, child, method, params, node.#params);
							if (child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, params, node.#params);
						} else {
							child.#params = params;
							tempNodes.push(child);
						}
					}
				}
			}
			const shifted = curNodesQueue.shift();
			curNodes = shifted ? tempNodes.concat(shifted) : tempNodes;
		}
		if (handlerSets[1]) handlerSets.sort((a, b) => {
			return a.score - b.score;
		});
		return [handlerSets.map(({ handler, params }) => [handler, params])];
	}
};
// node_modules/hono/dist/router/trie-router/router.js
var TrieRouter = class {
	name = "TrieRouter";
	#node = new Node();
	add(method, path, handler) {
		if (hasProtoParam(path)) throw new UnsupportedPathError(path);
		for (const result of checkOptionalParameter(path) || [path]) this.#node.insert(method, result, handler);
	}
	match(method, path) {
		return this.#node.search(method, path);
	}
};
// node_modules/hono/dist/hono.js
var Hono = class extends Hono$1 {
	constructor(options = {}) {
		super(options);
		this.router = options.router ?? new SmartRouter({ routers: [new RegExpRouter(), new TrieRouter()] });
	}
};
// shared/logic.ts
var SHARE_CATEGORIES = [
	"activities",
	"plan",
	"garmin",
	"sleep",
	"strength"
];
var SHARE_DEFAULTS = {
	activities: true,
	plan: true,
	strength: true,
	garmin: false,
	sleep: false
};
function isoDate(d) {
	return d.toISOString().slice(0, 10);
}
function addDays(date, n) {
	const d = /* @__PURE__ */ new Date(date + "T00:00:00Z");
	d.setUTCDate(d.getUTCDate() + n);
	return isoDate(d);
}
/** Montag der Woche, in der `date` liegt. */
function weekStart(date) {
	return addDays(date, -(((/* @__PURE__ */ new Date(date + "T00:00:00Z")).getUTCDay() + 6) % 7));
}
function monthStart(date) {
	return date.slice(0, 8) + "01";
}
var RECOVERY_WEIGHTS = {
	sleep: .35,
	hrv: .25,
	bodyBattery: .25,
	stress: .15
};
var clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
/** HRV relativ zur persönlichen Baseline als 0–100. */
function hrvSubscore(m, recentHrv) {
	if (m.hrv_avg == null) return null;
	let lo = m.hrv_baseline_low ?? null;
	let hi = m.hrv_baseline_high ?? null;
	if (lo == null || hi == null) {
		const vals = recentHrv.filter((v) => v > 0);
		if (vals.length < 3) return 70;
		const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
		lo = mean * .9;
		hi = mean * 1.1;
	}
	if (m.hrv_avg >= lo && m.hrv_avg <= hi) return 85;
	if (m.hrv_avg > hi) return 95;
	return clamp(85 - (lo - m.hrv_avg) / lo * 250);
}
function recovery(m, recentHrv = []) {
	if (!m) return {
		score: null,
		label: "keine Daten",
		advice: "Verbinde Garmin, dann gibt es hier jeden Morgen deinen Erholungs-Check.",
		factors: []
	};
	const parts = [];
	const sleep = m.sleep_score ?? (m.sleep_s != null ? clamp(m.sleep_s / 28800 * 90) : null);
	if (sleep != null) parts.push({
		key: "sleep",
		label: "Schlaf",
		value: Math.round(sleep),
		weight: RECOVERY_WEIGHTS.sleep
	});
	const hrv = hrvSubscore(m, recentHrv);
	if (hrv != null) parts.push({
		key: "hrv",
		label: "HRV",
		value: Math.round(hrv),
		weight: RECOVERY_WEIGHTS.hrv
	});
	if (m.body_battery_high != null) parts.push({
		key: "bodyBattery",
		label: "Body Battery",
		value: clamp(m.body_battery_high),
		weight: RECOVERY_WEIGHTS.bodyBattery
	});
	if (m.stress_avg != null) parts.push({
		key: "stress",
		label: "Wenig Stress",
		value: clamp(100 - m.stress_avg),
		weight: RECOVERY_WEIGHTS.stress
	});
	if (parts.length === 0) return {
		score: null,
		label: "keine Daten",
		advice: "Für heute fehlen noch Werte von der Uhr.",
		factors: []
	};
	const wsum = parts.reduce((a, p) => a + p.weight, 0);
	const score = Math.round(parts.reduce((a, p) => a + p.value * p.weight, 0) / wsum);
	let label, advice;
	if (score >= 75) {
		label = "bereit";
		advice = "Gut erholt. Heute passt auch eine harte Einheit.";
	} else if (score >= 55) {
		label = "okay";
		advice = "Solide, aber nicht voll erholt. Lieber locker oder Technik.";
	} else {
		label = "erholen";
		advice = "Dein Körper braucht Pause. Ruhetag oder nur ganz locker bewegen.";
	}
	const weakest = parts.slice().sort((a, b) => a.value - b.value)[0];
	if (weakest.value < 60) advice += ` Am schwächsten ist gerade: ${weakest.label}.`;
	return {
		score,
		label,
		advice,
		factors: parts
	};
}
var HARD = /intervall|tempo|schwelle|hart|langer lauf|long|vo2|berg/i;
/**
* Schaut auf die letzten Nächte und die geplanten harten Einheiten der nächsten 2 Tage.
* Nach zwei kurzen Nächten oder HRV unter Baseline wird die nächste harte Einheit entschärft.
*/
function coachSuggestion(today, recent, sessions, recentHrv = []) {
	const lastNights = recent.filter((m) => m.date <= today).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
	const shortNights = lastNights.filter((m) => m.sleep_s != null && m.sleep_s < 23400).length;
	const latest = lastNights[0] ?? null;
	const hrv = latest ? hrvSubscore(latest, recentHrv) : null;
	const hrvLow = hrv != null && hrv < 60;
	if (shortNights < 2 && !hrvLow) return null;
	const upcoming = sessions.filter((s) => !s.done && s.date >= today && s.date <= addDays(today, 2) && HARD.test(s.title + " " + (s.detail ?? ""))).sort((a, b) => a.date.localeCompare(b.date));
	if (upcoming.length === 0) return null;
	const s = upcoming[0];
	const reasons = [];
	if (shortNights >= 2) reasons.push(`${shortNights} der letzten 3 Nächte waren unter 6,5 Stunden`);
	if (hrvLow) reasons.push("deine HRV liegt unter deinem Normalbereich");
	const message = `${reasons.join(" und ")}. Ich würde „${s.title}“ um einen Tag schieben und stattdessen locker trainieren.`;
	return {
		message: message.charAt(0).toUpperCase() + message.slice(1),
		sessionId: s.id,
		moveTo: addDays(s.date, 1),
		easy: {
			date: s.date,
			kind: "run",
			title: "Lockerer Lauf",
			detail: "Zone 2, 30 bis 45 min (vom Coach angepasst)"
		}
	};
}
/** Aufeinanderfolgende Tage bis heute (oder gestern), an denen `active` true ist. */
function streak(activeDates, today) {
	let d = activeDates.has(today) ? today : addDays(today, -1);
	let n = 0;
	while (activeDates.has(d)) {
		n++;
		d = addDays(d, -1);
	}
	return n;
}
function activeDays(acts, metrics, minSteps = 1e4) {
	const s = /* @__PURE__ */ new Set();
	for (const a of acts) s.add(a.start_time.slice(0, 10));
	for (const m of metrics) if ((m.steps ?? 0) >= minSteps) s.add(m.date);
	return s;
}
function badges(acts, metrics) {
	const runs = acts.filter((a) => a.type === "run");
	const longest = Math.max(0, ...runs.map((a) => a.distance_m ?? 0));
	const tenK = runs.some((a) => (a.distance_m ?? 0) >= 1e4 && (a.duration_s ?? 1e400) / ((a.distance_m ?? 1) / 1e3) <= 288);
	const byMonth = /* @__PURE__ */ new Map();
	for (const a of acts) byMonth.set(a.start_time.slice(0, 7), (byMonth.get(a.start_time.slice(0, 7)) ?? 0) + (a.distance_m ?? 0));
	const byDayElev = /* @__PURE__ */ new Map();
	for (const a of acts) byDayElev.set(a.start_time.slice(0, 10), (byDayElev.get(a.start_time.slice(0, 10)) ?? 0) + (a.elevation_gain_m ?? 0));
	const early = acts.some((a) => {
		const h = new Date(a.start_time).getUTCHours();
		return h >= 3 && h < 6;
	});
	const goodSleepWeek = (() => {
		const sorted = metrics.filter((m) => m.sleep_s != null).sort((a, b) => a.date.localeCompare(b.date));
		let run = 0;
		for (const m of sorted) {
			run = (m.sleep_s ?? 0) >= 27e3 ? run + 1 : 0;
			if (run >= 7) return true;
		}
		return false;
	})();
	return [
		{
			id: "hm",
			name: "Erster Halbmarathon",
			earned: longest >= 21097
		},
		{
			id: "10k48",
			name: "10 km unter 48 min",
			earned: tenK
		},
		{
			id: "100km",
			name: "100 km in einem Monat",
			earned: [...byMonth.values()].some((v) => v >= 1e5)
		},
		{
			id: "early",
			name: "Frühaufsteher",
			earned: early
		},
		{
			id: "1000hm",
			name: "1.000 hm an einem Tag",
			earned: [...byDayElev.values()].some((v) => v >= 1e3)
		},
		{
			id: "sleep",
			name: "7 Nächte über 7,5 h",
			earned: goodSleepWeek
		},
		{
			id: "marathon",
			name: "Marathon",
			earned: longest >= 42195
		}
	];
}
function leaderboard(userIds, values) {
	return userIds.map((id) => ({
		user_id: id,
		value: values.get(id) ?? 0
	})).sort((a, b) => b.value - a.value);
}
function sumBy(acts, from, to, field, types) {
	const m = /* @__PURE__ */ new Map();
	for (const a of acts) {
		const d = a.start_time.slice(0, 10);
		if (d < from || d > to) continue;
		if (types && !types.includes(a.type)) continue;
		m.set(a.user_id, (m.get(a.user_id) ?? 0) + (a[field] ?? 0));
	}
	return m;
}
function bestEfforts(acts) {
	const targets = [
		["5 km", 5e3],
		["10 km", 1e4],
		["Halbmarathon", 21097.5],
		["Marathon", 42195]
	];
	const runs = acts.filter((a) => a.type === "run" && a.distance_m && a.duration_s);
	const out = [];
	for (const [label, dist] of targets) {
		const cands = runs.filter((a) => a.distance_m >= dist);
		if (!cands.length) continue;
		const best = Math.min(...cands.map((a) => a.duration_s / a.distance_m * dist));
		out.push({
			label,
			seconds: Math.round(best)
		});
	}
	return out;
}
/** Douglas-Peucker light: jeden n-ten Punkt behalten, max. `max` Punkte. */
function simplifyRoute(points, max = 200) {
	if (points.length <= max) return points;
	const step = points.length / max;
	const out = [];
	for (let i = 0; i < max; i++) out.push(points[Math.floor(i * step)]);
	out.push(points[points.length - 1]);
	return out.map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5]);
}
// node_modules/hono/dist/helper/handler/define-middleware.js
var defineMiddleware = (middleware) => middleware;
// node_modules/hono/dist/helper/factory/index.js
var createMiddleware = defineMiddleware;
// node_modules/jose/dist/webapi/lib/buffer_utils.js
var encoder = new TextEncoder();
var decoder = new TextDecoder();
var strictDecoder = new TextDecoder("utf-8", { fatal: !0 });
function concat(...buffers) {
	const size = buffers.reduce((acc, { length }) => acc + length, 0), buf = new Uint8Array(size);
	let i = 0;
	for (const buffer of buffers) buf.set(buffer, i), i += buffer.length;
	return buf;
}
var NON_ASCII = /[^\x00-\x7f]/;
function encode(string) {
	if (typeof string == "string" && string.length >= 128) {
		if (NON_ASCII.test(string)) throw new TypeError("non-ASCII string encountered in encode()");
		return encoder.encode(string);
	}
	const bytes = new Uint8Array(string.length);
	for (let i = 0; i < string.length; i++) {
		const code = string.charCodeAt(i);
		if (code > 127) throw new TypeError("non-ASCII string encountered in encode()");
		bytes[i] = code;
	}
	return bytes;
}
function decodeBase64(encoded, url = !1) {
	if (Uint8Array.fromBase64) return Uint8Array.fromBase64(encoded, { alphabet: url ? "base64url" : "base64" });
	if (url) {
		if (encoded.includes("+") || encoded.includes("/")) throw new TypeError("Invalid base64url");
		encoded = encoded.replace(/-/g, "+").replace(/_/g, "/");
	}
	const binary = atob(encoded), bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}
// node_modules/jose/dist/webapi/util/errors.js
var JOSEError = class extends Error {
	static code = "ERR_JOSE_GENERIC";
	code = "ERR_JOSE_GENERIC";
	constructor(message, options) {
		super(message, options), this.name = this.constructor.name, Error.captureStackTrace?.(this, this.constructor);
	}
};
var JWTClaimValidationFailed = class extends JOSEError {
	static code = "ERR_JWT_CLAIM_VALIDATION_FAILED";
	code = "ERR_JWT_CLAIM_VALIDATION_FAILED";
	claim;
	reason;
	payload;
	constructor(message, payload, claim = "unspecified", reason = "unspecified") {
		super(message, { cause: {
			claim,
			reason,
			payload
		} }), this.claim = claim, this.reason = reason, this.payload = payload;
	}
};
var JWTExpired = class extends JOSEError {
	static code = "ERR_JWT_EXPIRED";
	code = "ERR_JWT_EXPIRED";
	claim;
	reason;
	payload;
	constructor(message, payload, claim = "unspecified", reason = "unspecified") {
		super(message, { cause: {
			claim,
			reason,
			payload
		} }), this.claim = claim, this.reason = reason, this.payload = payload;
	}
};
var JOSEAlgNotAllowed = class extends JOSEError {
	static code = "ERR_JOSE_ALG_NOT_ALLOWED";
	code = "ERR_JOSE_ALG_NOT_ALLOWED";
};
var JOSENotSupported = class extends JOSEError {
	static code = "ERR_JOSE_NOT_SUPPORTED";
	code = "ERR_JOSE_NOT_SUPPORTED";
};
var JWSInvalid = class extends JOSEError {
	static code = "ERR_JWS_INVALID";
	code = "ERR_JWS_INVALID";
};
var JWTInvalid = class extends JOSEError {
	static code = "ERR_JWT_INVALID";
	code = "ERR_JWT_INVALID";
};
var JWKSInvalid = class extends JOSEError {
	static code = "ERR_JWKS_INVALID";
	code = "ERR_JWKS_INVALID";
};
var JWKSNoMatchingKey = class extends JOSEError {
	static code = "ERR_JWKS_NO_MATCHING_KEY";
	code = "ERR_JWKS_NO_MATCHING_KEY";
	constructor(message = "no applicable key found in the JSON Web Key Set", options) {
		super(message, options);
	}
};
var JWKSMultipleMatchingKeys = class extends JOSEError {
	[Symbol.asyncIterator] = async function* () {};
	static code = "ERR_JWKS_MULTIPLE_MATCHING_KEYS";
	code = "ERR_JWKS_MULTIPLE_MATCHING_KEYS";
	constructor(message = "multiple matching keys found in the JSON Web Key Set", options) {
		super(message, options);
	}
};
var JWKSTimeout = class extends JOSEError {
	static code = "ERR_JWKS_TIMEOUT";
	code = "ERR_JWKS_TIMEOUT";
	constructor(message = "request timed out", options) {
		super(message, options);
	}
};
var JWSSignatureVerificationFailed = class extends JOSEError {
	static code = "ERR_JWS_SIGNATURE_VERIFICATION_FAILED";
	code = "ERR_JWS_SIGNATURE_VERIFICATION_FAILED";
	constructor(message = "signature verification failed", options) {
		super(message, options);
	}
};
// node_modules/jose/dist/webapi/util/base64url.js
var invalid = "The input to be decoded is not correctly encoded.";
function decode(input) {
	try {
		return decodeBase64(typeof input == "string" ? input : decoder.decode(input), !0);
	} catch (cause) {
		throw new TypeError(invalid, { cause });
	}
}
// node_modules/jose/dist/webapi/lib/validate.js
function isObject(input) {
	if (typeof input != "object" || input === null || Object.prototype.toString.call(input) !== "[object Object]") return !1;
	const prototype = Object.getPrototypeOf(input);
	return prototype === null || Object.getPrototypeOf(prototype) === null;
}
function isJwkSet(input) {
	return isObject(input) && Array.isArray(input.keys) && Array.from(input.keys).every(isObject);
}
function isDisjoint(...headers) {
	const parameters = /* @__PURE__ */ new Set();
	for (const header of headers) if (header) for (const parameter of Object.keys(header)) {
		if (parameters.has(parameter)) return !1;
		parameters.add(parameter);
	}
	return !0;
}
function decodeBase64url(value, label, ErrorClass) {
	try {
		return decode(value);
	} catch (cause) {
		throw new ErrorClass(`Failed to base64url decode the ${label}`, { cause });
	}
}
function encodeAsciiMember(value, label, ErrorClass) {
	try {
		return encode(value);
	} catch (cause) {
		throw new ErrorClass(`The ${label} is not a valid base64url string`, { cause });
	}
}
function parseJoseHeader(encodedProtectedHeader, ErrorClass, message) {
	let parsed;
	try {
		parsed = JSON.parse(strictDecoder.decode(decode(encodedProtectedHeader)));
	} catch (cause) {
		throw new ErrorClass(message, { cause });
	}
	if (!isObject(parsed)) throw new ErrorClass(message);
	return parsed;
}
var JWS_RECOGNIZED = {
	__proto__: null,
	b64: !0
};
function validateAlgorithms(option, algorithms) {
	if (algorithms !== void 0 && (!Array.isArray(algorithms) || algorithms.some((s) => typeof s != "string"))) throw new TypeError(`"${option}" option must be an array of strings`);
	return algorithms === void 0 ? void 0 : new Set(algorithms);
}
function validateCrit(Err, recognizedDefault, recognizedOption, protectedHeader, joseHeader) {
	if (joseHeader.crit !== void 0 && protectedHeader?.crit === void 0) throw new Err("\"crit\" (Critical) Header Parameter MUST be integrity protected");
	if (!protectedHeader || protectedHeader.crit === void 0) return [];
	if (!Array.isArray(protectedHeader.crit) || protectedHeader.crit.length === 0 || protectedHeader.crit.some((input) => typeof input != "string" || input.length === 0)) throw new Err("\"crit\" (Critical) Header Parameter MUST be an array of non-empty strings when present");
	const recognized = recognizedOption === void 0 ? recognizedDefault : {
		__proto__: null,
		...recognizedOption,
		...recognizedDefault
	};
	for (const parameter of protectedHeader.crit) {
		if (!(parameter in recognized)) throw new JOSENotSupported(`Extension Header Parameter "${parameter}" is not recognized`);
		if (!Object.hasOwn(joseHeader, parameter) || joseHeader[parameter] === void 0) throw new Err(`Extension Header Parameter "${parameter}" is missing`);
		if (recognized[parameter] && (!Object.hasOwn(protectedHeader, parameter) || protectedHeader[parameter] === void 0)) throw new Err(`Extension Header Parameter "${parameter}" MUST be integrity protected`);
	}
	return protectedHeader.crit;
}
function validateB64(protectedHeader, extensions) {
	if (extensions.includes("b64")) {
		const b64 = protectedHeader.b64;
		if (typeof b64 != "boolean") throw new JWSInvalid("The \"b64\" (base64url-encode payload) Header Parameter must be a boolean");
		return b64;
	}
	return !0;
}
// node_modules/jose/dist/webapi/lib/key.js
var tag = (key) => key[Symbol.toStringTag];
var jwkMatchesOp = (entry, key, usage) => {
	const { alg } = entry;
	if (key.use !== void 0) {
		const expected = usage === "sign" || usage === "verify" ? "sig" : "enc";
		if (key.use !== expected) throw new TypeError(`Invalid key for this operation, its "use" must be "${expected}" when present`);
	}
	if (key.kty === "AKP" && key.alg === void 0) throw new TypeError("missing \"alg\" (Algorithm) Parameter value");
	if (key.alg !== void 0 && key.alg !== alg) throw new TypeError(`Invalid key for this operation, its "alg" must be "${alg}" when present`);
	if (Array.isArray(key.key_ops)) {
		const expectedKeyOp = usage === "encrypt" || usage === "decrypt" ? entry.ops?.[usage === "encrypt" ? 0 : 1] : usage;
		if (expectedKeyOp && !key.key_ops.includes(expectedKeyOp)) throw new TypeError(`Invalid key for this operation, its "key_ops" must include "${expectedKeyOp}" when present`);
	}
};
async function prepareKey(entry, key, usage) {
	const { alg, secret } = entry, requiresPrivateKey = usage === "decrypt" || usage === "sign";
	if (secret && key instanceof Uint8Array) return key;
	let normalized, keyObject;
	if (isObject(key)) {
		if (normalized = normalizeJwk(key), typeof normalized.kty != "string") throw invalidKeyType(alg, key, secret);
		if (!(secret ? normalized.kty === "oct" && typeof normalized.k == "string" : normalized.kty !== "oct" && (requiresPrivateKey ? normalized.kty === "AKP" && typeof normalized.priv == "string" || typeof normalized.d == "string" : normalized.d === void 0 && normalized.priv === void 0))) throw new TypeError(secret ? "JSON Web Key for symmetric algorithms must have JWK \"kty\" (Key Type) equal to \"oct\" and the JWK \"k\" (Key Value) present" : `JSON Web Key for this operation must be a ${requiresPrivateKey ? "private" : "public"} JWK`);
		if (jwkMatchesOp(entry, normalized, usage), normalized.kty === "oct") return decode(normalized.k);
		if (!Object.isFrozen(key)) {
			const { key_ops } = key;
			Array.isArray(key_ops) && Object.freeze(key_ops), Object.freeze(key);
		}
	} else {
		if (!isKeyLike(key)) throw invalidKeyType(alg, key, secret);
		const expectedType = secret ? "secret" : requiresPrivateKey ? "private" : "public";
		if (key.type !== expectedType && (secret || [
			"secret",
			"public",
			"private"
		].includes(key.type))) throw new TypeError(`${tag(key)} instances must be of type "${expectedType}" for the ${alg} algorithm`);
		if (isCryptoKey(key)) return key;
		if (keyObject = key, keyObject.type === "secret") return keyObject.export();
	}
	cache ||= /* @__PURE__ */ new WeakMap();
	const cacheKey = key;
	let cached = cache.get(cacheKey);
	if (cached?.[alg]) return cached[alg];
	if (cached || cache.set(cacheKey, cached = {}), keyObject && typeof keyObject.toCryptoKey == "function") {
		const isPublic = keyObject.type === "public", crv = nist[keyObject.asymmetricKeyDetails?.namedCurve], params = entry.resolve?.({
			crv,
			asymmetricKeyType: keyObject.asymmetricKeyType
		}) ?? entry.subtle;
		return cached[alg] = keyObject.toCryptoKey(params, isPublic, entry.usages[isPublic ? 0 : 1]);
	}
	return normalized ??= keyObject.export({ format: "jwk" }), normalized.alg = alg, cached[alg] = await jwkToKey(entry, normalized);
}
var cache;
var nist = {
	__proto__: null,
	prime256v1: "P-256",
	secp384r1: "P-384",
	secp521r1: "P-521"
};
var isCryptoKey = (key) => {
	if (key?.[Symbol.toStringTag] === "CryptoKey") return !0;
	try {
		return key instanceof CryptoKey;
	} catch {
		return !1;
	}
};
var isKeyObject = (key) => key?.[Symbol.toStringTag] === "KeyObject";
var isKeyLike = (key) => isCryptoKey(key) || isKeyObject(key);
function message(msg, actual, ...types) {
	if (types.length > 2) {
		const last = types.pop();
		msg += `one of type ${types.join(", ")}, or ${last}.`;
	} else types.length === 2 ? msg += `one of type ${types[0]} or ${types[1]}.` : msg += `of type ${types[0]}.`;
	return actual == null ? msg += ` Received ${actual}` : typeof actual == "function" && actual.name ? msg += ` Received function ${actual.name}` : typeof actual == "object" && actual != null && actual.constructor?.name && (msg += ` Received an instance of ${actual.constructor.name}`), msg;
}
function invalidKeyType(alg, actual, secret) {
	const types = [
		"CryptoKey",
		"KeyObject",
		"JSON Web Key"
	];
	return secret && types.push("Uint8Array"), new TypeError(message(`Key for the ${alg} algorithm must be `, actual, ...types));
}
var unusable = (name, prop = "algorithm.name") => /* @__PURE__ */ new TypeError(`CryptoKey does not support this operation, its ${prop} must be ${name}`);
function checkUsage(key, usage) {
	if (usage && !key.usages.includes(usage)) throw new TypeError(`CryptoKey does not support this operation, its usages must include ${usage}.`);
}
function checkModulusLength(alg, key) {
	const { modulusLength } = key.algorithm;
	if (typeof modulusLength != "number" || modulusLength < 2048) throw new TypeError(`${alg} requires key modulusLength to be 2048 bits or larger`);
}
function checkCryptoKey(key, expected, usage) {
	const algorithm = key.algorithm;
	if (algorithm.name !== expected.name) throw unusable(expected.name);
	if (expected.hash && algorithm.hash?.name !== expected.hash) throw unusable(expected.hash, "algorithm.hash");
	if (expected.namedCurve && algorithm.namedCurve !== expected.namedCurve) throw unusable(expected.namedCurve, "algorithm.namedCurve");
	if (expected.length !== void 0 && algorithm.length !== expected.length) throw unusable(expected.length, "algorithm.length");
	checkUsage(key, usage);
}
function snapshotJwk(jwk) {
	return {
		__proto__: null,
		...jwk
	};
}
function normalizeJwk(jwk) {
	const normalized = snapshotJwk(jwk);
	if (normalized.ext !== void 0 && typeof normalized.ext != "boolean") throw new TypeError("\"ext\" (Extractable) Parameter must be a boolean");
	if (normalized.key_ops !== void 0) {
		const value = normalized.key_ops, keyOps = Array.isArray(value) ? [...value] : void 0;
		if (!keyOps || keyOps.some((operation) => typeof operation != "string") || new Set(keyOps).size !== keyOps.length) throw new TypeError("\"key_ops\" (Key Operations) Parameter must be an array of unique strings");
		normalized.key_ops = keyOps;
	}
	return normalized;
}
async function jwkToKey(entry, jwk, extractable) {
	if (!entry.kty.includes(jwk.kty)) throw new JOSENotSupported("Invalid or unsupported JWK \"alg\" (Algorithm) Parameter value");
	const algorithm = entry.resolve?.({
		kty: jwk.kty,
		crv: jwk.crv
	}) ?? entry.subtle, isPrivate = !!(jwk.d || jwk.priv), keyData = {
		...jwk,
		ext: extractable ?? jwk.ext
	};
	return keyData.kty !== "AKP" && delete keyData.alg, delete keyData.use, crypto.subtle.importKey("jwk", keyData, algorithm, keyData.ext ?? !isPrivate, jwk.key_ops ?? entry.usages[isPrivate ? 1 : 0]);
}
async function rawKey(key, expected, usage, extractable = !1) {
	return key instanceof Uint8Array && (key = await crypto.subtle.importKey("raw", key, expected, extractable, [usage])), checkCryptoKey(key, expected, usage), key;
}
// node_modules/jose/dist/webapi/lib/key_descriptor.js
function table(entries) {
	const out = { __proto__: null };
	for (const alg in entries) out[alg] = {
		...entries[alg],
		alg
	};
	return out;
}
// node_modules/jose/dist/webapi/lib/jws_algorithms.js
var sig = [["verify"], ["sign"]];
function hmac(bits) {
	const subtle = {
		name: "HMAC",
		hash: `SHA-${bits}`
	};
	return {
		kty: ["oct"],
		secret: !0,
		subtle,
		signing: subtle,
		usages: sig
	};
}
function rsa(bits, saltLength) {
	const subtle = {
		name: saltLength ? "RSA-PSS" : "RSASSA-PKCS1-v1_5",
		hash: `SHA-${bits}`
	};
	return {
		kty: ["RSA"],
		subtle,
		signing: saltLength ? {
			...subtle,
			saltLength
		} : subtle,
		usages: sig,
		minRsaBits: 2048
	};
}
function ecdsa(crv, bits) {
	return {
		kty: ["EC"],
		crv,
		rawKeyFormats: ["raw"],
		subtle: {
			name: "ECDSA",
			namedCurve: crv
		},
		signing: {
			name: "ECDSA",
			hash: `SHA-${bits}`
		},
		usages: sig
	};
}
function eddsa() {
	const subtle = { name: "Ed25519" };
	return {
		kty: ["OKP"],
		crv: "Ed25519",
		rawKeyFormats: ["raw"],
		subtle,
		signing: subtle,
		usages: sig
	};
}
function mldsa(parameterSet) {
	const subtle = { name: `ML-DSA-${parameterSet}` };
	return {
		kty: ["AKP"],
		rawKeyFormats: ["raw-public", "raw-seed"],
		subtle,
		signing: subtle,
		usages: sig
	};
}
var JWS = table({
	HS256: hmac(256),
	HS384: hmac(384),
	HS512: hmac(512),
	RS256: rsa(256),
	RS384: rsa(384),
	RS512: rsa(512),
	PS256: rsa(256, 32),
	PS384: rsa(384, 48),
	PS512: rsa(512, 64),
	ES256: ecdsa("P-256", 256),
	ES384: ecdsa("P-384", 384),
	ES512: ecdsa("P-521", 512),
	EdDSA: eddsa(),
	Ed25519: eddsa(),
	"ML-DSA-44": mldsa(44),
	"ML-DSA-65": mldsa(65),
	"ML-DSA-87": mldsa(87)
});
function jwsAlgorithm(alg) {
	const entry = typeof alg == "string" ? JWS[alg] : void 0;
	if (!entry) throw new JOSENotSupported(`alg ${alg} is not supported either by JOSE or your javascript runtime`);
	return entry;
}
// node_modules/jose/dist/webapi/lib/jws_verify.js
function prepareVerify(options) {
	return [options && validateAlgorithms("algorithms", options.algorithms), options?.crit];
}
function parseProtectedHeader(encodedProtectedHeader) {
	return encodedProtectedHeader === void 0 ? {} : parseJoseHeader(encodedProtectedHeader, JWSInvalid, "JWS Protected Header is invalid");
}
function encodeCompactUnencodedPayload(payload) {
	try {
		return encode(payload);
	} catch (cause) {
		throw new JWSInvalid("JWS Compact Serialization payload must use only ASCII characters", { cause });
	}
}
async function verifySignature(jws, shared, key, encodeUnencodedPayload, parsedProtected) {
	const { protected: encodedProtectedHeader, header, payload: inputPayload } = jws, protectedHeader = parsedProtected ?? parseProtectedHeader(encodedProtectedHeader);
	if (!isDisjoint(protectedHeader, header)) throw new JWSInvalid("JWS Protected and JWS Unprotected Header Parameter names must be disjoint");
	const joseHeader = {
		...protectedHeader,
		...header
	}, b64 = validateB64(protectedHeader, validateCrit(JWSInvalid, JWS_RECOGNIZED, shared[1], protectedHeader, joseHeader)), { alg } = joseHeader;
	if (typeof alg != "string" || !alg) throw new JWSInvalid("JWS \"alg\" (Algorithm) Header Parameter missing or invalid");
	if (shared[0] && !shared[0].has(alg)) throw new JOSEAlgNotAllowed("\"alg\" (Algorithm) Header Parameter value not allowed");
	if (b64) {
		if (typeof inputPayload != "string") throw new JWSInvalid("JWS Payload must be a string");
	} else if (typeof inputPayload != "string" && !(inputPayload instanceof Uint8Array)) throw new JWSInvalid("JWS Payload must be a string or an Uint8Array instance");
	const signingPayload = b64 || typeof inputPayload != "string" ? inputPayload : encodeUnencodedPayload(inputPayload);
	let resolvedKey = !1;
	typeof key == "function" && (key = await key(structuredClone(protectedHeader), structuredClone(jws)), resolvedKey = !0);
	const entry = jwsAlgorithm(alg), signingInput = concat(encodedProtectedHeader !== void 0 ? encode(encodedProtectedHeader) : /* @__PURE__ */ new Uint8Array(), encode("."), typeof signingPayload == "string" ? shared[2] ??= encodeAsciiMember(signingPayload, "payload", JWSInvalid) : signingPayload), signature = decodeBase64url(jws.signature, "signature", JWSInvalid), verificationKey = await prepareKey(entry, key, "verify"), cryptoKey = await rawKey(verificationKey, entry.subtle, "verify");
	entry.minRsaBits && checkModulusLength(entry.alg, cryptoKey);
	let verified = !1;
	try {
		verified = await crypto.subtle.verify(entry.signing, cryptoKey, signature, signingInput);
	} catch (cause) {
		throw new JWSSignatureVerificationFailed(void 0, { cause });
	}
	if (!verified) throw new JWSSignatureVerificationFailed();
	const result = { payload: typeof signingPayload == "string" ? decodeBase64url(signingPayload, "payload", JWSInvalid) : signingPayload };
	return encodedProtectedHeader !== void 0 && (result.protectedHeader = protectedHeader), header !== void 0 && (result.unprotectedHeader = header), resolvedKey ? [{
		...result,
		key: verificationKey
	}, b64] : [result, b64];
}
async function verifyCompact(jws, shared, key) {
	if (jws instanceof Uint8Array && (jws = decoder.decode(jws)), typeof jws != "string") throw new JWSInvalid("Compact JWS must be a string or Uint8Array");
	const { 0: protectedHeader, 1: payload, 2: signature, length } = jws.split(".");
	if (length !== 3) throw new JWSInvalid("Invalid Compact JWS");
	return verifySignature({
		payload,
		protected: protectedHeader,
		signature
	}, shared, key, encodeCompactUnencodedPayload);
}
// node_modules/jose/dist/webapi/lib/jwt_claims_set.js
var epoch = (date) => Math.floor(date.getTime() / 1e3);
var multipliers = {
	s: 1,
	m: 60,
	h: 3600,
	d: 86400,
	w: 604800,
	y: 31557600
};
var REGEX = /^(\+|\-)? ?(\d+|\d+\.\d+) ?(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)(?: (ago|from now))?$/i;
var checkFailed = "check_failed";
function invalidDuration() {
	throw new TypeError("Invalid time period format");
}
function secs(str) {
	typeof str != "string" && invalidDuration();
	const matched = REGEX.exec(str);
	(!matched || matched[4] && matched[1]) && invalidDuration();
	const value = parseFloat(matched[2]), durationSeconds = Math.round(value * multipliers[matched[3][0].toLowerCase()]);
	return Number.isFinite(durationSeconds) || invalidDuration(), matched[1] === "-" || matched[4]?.toLowerCase() === "ago" ? -durationSeconds : durationSeconds;
}
function validateInput(label, input) {
	if (!Number.isFinite(input)) throw new TypeError(`Invalid ${label} input`);
	return input;
}
var normalizeTyp = (value) => {
	const normalized = value.toLowerCase();
	return value.includes("/") ? normalized : `application/${normalized}`;
};
var checkAudiencePresence = (audPayload, audOption) => {
	if (typeof audOption == "string") audOption = [audOption];
	else if (!Array.isArray(audOption)) return !1;
	return typeof audPayload == "string" ? audOption.includes(audPayload) : Array.isArray(audPayload) ? audOption.some((aud) => typeof aud == "string" && audPayload.includes(aud)) : !1;
};
function validateNumericDate(claimsSet, claim, required = !1) {
	const value = claimsSet[claim];
	if (!(value === void 0 && !required)) {
		if (typeof value != "number") throw new JWTClaimValidationFailed(`"${claim}" claim must be a number`, claimsSet, claim, "invalid");
		return value;
	}
}
function unexpectedClaim(claimsSet, claim) {
	throw new JWTClaimValidationFailed(`unexpected "${claim}" claim value`, claimsSet, claim, checkFailed);
}
function validateClaimsSet(protectedHeader, claimsSetBytes, options = {}) {
	let claimsSet;
	try {
		claimsSet = JSON.parse(strictDecoder.decode(claimsSetBytes));
	} catch (cause) {
		throw new JWTInvalid("JWT Claims Set must be a top-level JSON object", { cause });
	}
	if (!isObject(claimsSet)) throw new JWTInvalid("JWT Claims Set must be a top-level JSON object");
	const { typ } = options;
	if (typ !== void 0 && (typeof protectedHeader.typ != "string" || normalizeTyp(protectedHeader.typ) !== normalizeTyp(typ))) throw new JWTClaimValidationFailed("unexpected \"typ\" JWT header value", claimsSet, "typ", checkFailed);
	const { requiredClaims = [], issuer, subject, audience, maxTokenAge } = options, presenceCheck = [...requiredClaims];
	maxTokenAge !== void 0 && presenceCheck.push("iat"), audience !== void 0 && presenceCheck.push("aud"), subject !== void 0 && presenceCheck.push("sub"), issuer !== void 0 && presenceCheck.push("iss");
	for (const claim of new Set(presenceCheck.reverse())) if (!Object.hasOwn(claimsSet, claim)) throw new JWTClaimValidationFailed(`missing required "${claim}" claim`, claimsSet, claim, "missing");
	issuer !== void 0 && !(Array.isArray(issuer) ? issuer : [issuer]).includes(claimsSet.iss) && unexpectedClaim(claimsSet, "iss"), subject !== void 0 && claimsSet.sub !== subject && unexpectedClaim(claimsSet, "sub"), audience !== void 0 && !checkAudiencePresence(claimsSet.aud, audience) && unexpectedClaim(claimsSet, "aud");
	const { clockTolerance } = options;
	let tolerance = 0;
	if (typeof clockTolerance == "string") tolerance = secs(clockTolerance);
	else if (clockTolerance !== void 0) {
		if (typeof clockTolerance != "number") throw new TypeError("Invalid clockTolerance option type");
		tolerance = clockTolerance;
	}
	if (validateInput("clockTolerance option", tolerance), tolerance < 0) throw new TypeError("Invalid clockTolerance option input");
	const { currentDate } = options, now = validateInput("currentDate option", epoch(currentDate === void 0 ? /* @__PURE__ */ new Date() : currentDate)), iat = validateNumericDate(claimsSet, "iat", maxTokenAge !== void 0), nbf = validateNumericDate(claimsSet, "nbf");
	if (nbf !== void 0 && nbf > now + tolerance) throw new JWTClaimValidationFailed("\"nbf\" claim timestamp check failed", claimsSet, "nbf", checkFailed);
	const exp = validateNumericDate(claimsSet, "exp");
	if (exp !== void 0 && exp <= now - tolerance) throw new JWTExpired("\"exp\" claim timestamp check failed", claimsSet, "exp", checkFailed);
	if (maxTokenAge !== void 0) {
		const age = now - iat, max = validateInput("maxTokenAge option", typeof maxTokenAge == "number" ? maxTokenAge : secs(maxTokenAge));
		if (max < 0) throw new TypeError("Invalid maxTokenAge option input");
		if (age - tolerance > max) throw new JWTExpired("\"iat\" claim timestamp check failed (too far in the past)", claimsSet, "iat", checkFailed);
		if (age < -tolerance) throw new JWTClaimValidationFailed("\"iat\" claim timestamp check failed (it should be in the past)", claimsSet, "iat", checkFailed);
	}
	return claimsSet;
}
// node_modules/jose/dist/webapi/jwt/verify.js
async function jwtVerify(jwt, key, options) {
	const [verified, b64] = await verifyCompact(jwt, prepareVerify(options), key);
	if (!b64) throw new JWTInvalid("JWTs MUST NOT use unencoded payload");
	const payload = validateClaimsSet(verified.protectedHeader, verified.payload, options);
	return {
		...verified,
		payload
	};
}
// node_modules/jose/dist/webapi/jwks/local.js
function isUsableJWK(jwk, entry, alg, kid) {
	const { kty, key_ops: keyOps, ext, kid: jwkKid, alg: jwkAlg, use, crv } = jwk;
	return (ext === void 0 || typeof ext == "boolean") && (keyOps === void 0 || Array.isArray(keyOps) && keyOps.every((operation, index) => typeof operation == "string" && keyOps.indexOf(operation) === index) && keyOps.includes("verify")) && entry.kty.includes(kty) && (kid === void 0 || typeof kid == "string" && kid === jwkKid) && (jwkAlg === void 0 ? kty !== "AKP" : alg === jwkAlg) && (use === void 0 || use === "sig") && (!entry.crv || crv === entry.crv);
}
async function importWithAlgCache(cache, jwk, entry) {
	const cached = cache.get(jwk) || cache.set(jwk, {}).get(jwk), { alg } = entry;
	if (cached[alg] === void 0) {
		const pending = jwkToKey(entry, jwk, !0).then((key) => {
			if (key.type !== "public") throw new JWKSInvalid("JSON Web Key Set members must be public keys");
			return cached[alg] = key, key;
		}).catch((error) => {
			throw cached[alg] === pending && delete cached[alg], error;
		});
		cached[alg] = pending;
	}
	return cached[alg];
}
function createLocalJWKSet(jwks) {
	let snapshot;
	try {
		snapshot = structuredClone(jwks);
	} catch (cause) {
		throw new JWKSInvalid("JSON Web Key Set malformed", { cause });
	}
	if (!isJwkSet(snapshot)) throw new JWKSInvalid("JSON Web Key Set malformed");
	const metadata = snapshot.keys.map((jwk) => {
		const normalized = snapshotJwk(jwk);
		return Array.isArray(normalized.key_ops) && (normalized.key_ops = [...normalized.key_ops]), normalized;
	}), cached = /* @__PURE__ */ new WeakMap();
	return Object.defineProperty(async (protectedHeader, token) => {
		const { alg, kid } = {
			...protectedHeader,
			...token?.header
		}, entry = typeof alg == "string" ? JWS[alg] : void 0;
		if (!entry || entry.secret) throw new JOSENotSupported("Unsupported \"alg\" value for a JSON Web Key Set");
		const candidates = snapshot.keys.filter((_, index) => isUsableJWK(metadata[index], entry, alg, kid)), { 0: jwk, length } = candidates;
		if (!length) throw new JWKSNoMatchingKey();
		if (length !== 1) {
			const error = new JWKSMultipleMatchingKeys();
			throw error[Symbol.asyncIterator] = async function* () {
				for (const jwk2 of candidates) try {
					yield await importWithAlgCache(cached, jwk2, entry);
				} catch {}
			}, error;
		}
		return importWithAlgCache(cached, jwk, entry);
	}, "jwks", { value: () => structuredClone(snapshot) });
}
// node_modules/jose/dist/webapi/jwks/remote.js
function isCloudflareWorkers() {
	return typeof WebSocketPair < "u" || typeof navigator < "u" && navigator.userAgent === "Cloudflare-Workers" || typeof EdgeRuntime < "u" && EdgeRuntime === "vercel";
}
var USER_AGENT;
(typeof navigator > "u" || !navigator.userAgent?.startsWith?.("Mozilla/5.0 ")) && (USER_AGENT = "jose/v6.3.1");
var customFetch = /* @__PURE__ */ Symbol();
async function fetchJwks(url, headers, signal, fetchImpl = fetch) {
	const response = await fetchImpl(url, {
		method: "GET",
		signal,
		redirect: "manual",
		headers
	}).catch((err) => {
		throw err.name === "TimeoutError" ? new JWKSTimeout(void 0, { cause: err }) : err;
	});
	if (response.status !== 200) throw new JOSEError("Expected 200 OK from the JSON Web Key Set HTTP response");
	try {
		return await response.json();
	} catch (cause) {
		throw signal.aborted ? new JWKSTimeout(void 0, { cause }) : new JOSEError("Failed to parse the JSON Web Key Set HTTP response as JSON", { cause });
	}
}
var jwksCache = /* @__PURE__ */ Symbol();
function isFreshFor(timestamp, duration) {
	return Number.isFinite(timestamp) && Date.now() < timestamp + duration;
}
function validateDuration(value, fallback, option) {
	if (Number.isNaN(value)) throw new TypeError(`"${option}" option must not be NaN`);
	if (typeof value == "number" && value < 0) throw new TypeError(`"${option}" option must not be negative`);
	return typeof value == "number" ? value : fallback;
}
function createRemoteJWKSet(url, options) {
	if (!(url instanceof URL)) throw new TypeError("url must be an instance of URL");
	const href = new URL(url.href).href, opts = options ?? {}, timeoutOption = opts.timeoutDuration;
	if (typeof timeoutOption == "number" && (!Number.isInteger(timeoutOption) || timeoutOption < 0)) throw new TypeError("\"timeoutDuration\" option must be a non-negative integer");
	const timeoutDuration = typeof timeoutOption == "number" ? timeoutOption : 5e3, cooldownDuration = validateDuration(opts.cooldownDuration, 3e4, "cooldownDuration"), cacheMaxAge = validateDuration(opts.cacheMaxAge, 6e5, "cacheMaxAge"), headers = new Headers(opts.headers);
	USER_AGENT && !headers.has("User-Agent") && headers.set("User-Agent", USER_AGENT), headers.has("accept") || headers.set("accept", "application/json, application/jwk-set+json");
	const fetchImpl = opts[customFetch], cache = opts[jwksCache];
	let jwksTimestamp, pendingFetch, reloadSequence = 0, appliedSequence = 0, local;
	if (cache && typeof cache == "object") {
		const { uat, jwks } = cache;
		isFreshFor(uat, cacheMaxAge) && isJwkSet(jwks) && (jwksTimestamp = uat, local = createLocalJWKSet(jwks));
	}
	const reload = async () => {
		if (pendingFetch && isCloudflareWorkers() && (pendingFetch = void 0), !pendingFetch) {
			const sequence = ++reloadSequence, current = pendingFetch = fetchJwks(href, headers, AbortSignal.timeout(timeoutDuration), fetchImpl).then((json) => {
				const next = createLocalJWKSet(json);
				if (sequence <= appliedSequence) return;
				local = next;
				const updatedAt = Date.now();
				cache && (cache.uat = updatedAt, cache.jwks = json), jwksTimestamp = updatedAt, appliedSequence = sequence;
			}).finally(() => {
				pendingFetch === current && (pendingFetch = void 0);
			});
		}
		await pendingFetch;
	};
	return Object.defineProperties(async (protectedHeader, token) => {
		(!local || !isFreshFor(jwksTimestamp, cacheMaxAge)) && await reload();
		try {
			return await local(protectedHeader, token);
		} catch (err) {
			if (err instanceof JWKSNoMatchingKey && !isFreshFor(jwksTimestamp, cooldownDuration)) return await reload(), local(protectedHeader, token);
			throw err;
		}
	}, {
		coolingDown: {
			get: () => isFreshFor(jwksTimestamp, cooldownDuration),
			enumerable: !0
		},
		fresh: {
			get: () => isFreshFor(jwksTimestamp, cacheMaxAge),
			enumerable: !0
		},
		reload: {
			value: reload,
			enumerable: !0
		},
		reloading: {
			get: () => !!pendingFetch,
			enumerable: !0
		},
		jwks: {
			value: () => local?.jwks(),
			enumerable: !0
		}
	});
}
// worker/auth.ts
var jwks = null;
var jwksDomain = "";
async function emailFromRequest(req, env) {
	const token = req.headers.get("Cf-Access-Jwt-Assertion");
	if (token && env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
		if (!jwks || jwksDomain !== env.ACCESS_TEAM_DOMAIN) {
			jwks = createRemoteJWKSet(new URL(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`));
			jwksDomain = env.ACCESS_TEAM_DOMAIN;
		}
		const { payload } = await jwtVerify(token, jwks, {
			issuer: `https://${env.ACCESS_TEAM_DOMAIN}`,
			audience: env.ACCESS_AUD
		});
		return typeof payload.email === "string" ? payload.email.toLowerCase() : null;
	}
	if (env.DEV_USER_EMAIL && !env.ACCESS_AUD) return req.headers.get("X-Dev-User")?.toLowerCase() || env.DEV_USER_EMAIL.toLowerCase();
	return null;
}
var ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeInviteCode(name) {
	const prefix = (name.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase() || "FIT").slice(0, 4);
	const rnd = crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(4));
	return prefix + "-" + Array.from(rnd, (b) => ALPHABET[b % 32]).join("");
}
async function findOrCreate(db, email) {
	const existing = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
	if (existing) return existing;
	const raw = email.split("@")[0].replace(/[._-]+/g, " ").trim();
	const name = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "Neu";
	for (let i = 0; i < 5; i++) try {
		return await db.prepare("INSERT INTO users (email, name, invite_code) VALUES (?, ?, ?) RETURNING *").bind(email, name, makeInviteCode(name)).first();
	} catch (e) {
		if (!String(e).includes("UNIQUE")) throw e;
		const again = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
		if (again) return again;
	}
	throw new Error("Konnte keinen Einladungscode erzeugen");
}
var requireUser = createMiddleware(async (c, next) => {
	let email;
	try {
		email = await emailFromRequest(c.req.raw, c.env);
	} catch {
		return c.json({ error: "Login ungültig" }, 401);
	}
	if (!email) return c.json({ error: "Nicht angemeldet" }, 401);
	c.set("user", await findOrCreate(c.env.DB, email));
	await next();
});
// worker/crypto.ts
var b64 = {
	enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))),
	dec: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
};
async function key(secret) {
	const raw = b64.dec(secret);
	if (raw.length !== 32) throw new Error("ENCRYPTION_KEY muss 32 Byte (Base64) lang sein");
	return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encrypt(secret, plain) {
	const iv = crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(12));
	const ct = await crypto.subtle.encrypt({
		name: "AES-GCM",
		iv
	}, await key(secret), new TextEncoder().encode(plain));
	return b64.enc(iv) + "." + b64.enc(ct);
}
async function decrypt(secret, data) {
	const [iv, ct] = data.split(".");
	const pt = await crypto.subtle.decrypt({
		name: "AES-GCM",
		iv: b64.dec(iv)
	}, await key(secret), b64.dec(ct));
	return new TextDecoder().decode(pt);
}
// worker/garmin.ts
var TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
var GarminError = class extends Error {
	status;
	constructor(message, status) {
		super(message);
		this.status = status;
	}
};
async function garminFetch(url, init) {
	try {
		return await fetch(url, init);
	} catch {
		throw new GarminError("Garmin ist gerade nicht erreichbar");
	}
}
async function exchangeKey(env, apiKey) {
	const res = await garminFetch(env.GARMIN_API_BASE + TOKEN_PATH, {
		method: "POST",
		headers: {
			Authorization: `ApiKey ${apiKey.trim()}`,
			Accept: "*/*"
		}
	});
	if (!res.ok) {
		console.error("Garmin token exchange failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
		throw new GarminError(res.status === 401 || res.status === 403 ? "Garmin-Schlüssel ungültig oder abgelaufen" : `Garmin antwortet mit ${res.status}`, res.status);
	}
	const text = (await res.text()).trim();
	let body = {};
	let token;
	if (text.startsWith("{")) {
		body = JSON.parse(text);
		token = body.access_token ?? body.accessToken ?? body.token;
	} else if (text) token = text.replace(/^"|"$/g, "");
	if (!token) throw new GarminError("Garmin hat kein Token geliefert");
	const now = Math.floor(Date.now() / 1e3);
	let exp = Number(body.expires_at ?? body.expiresAt ?? 0);
	if (!exp && body.expires_in) exp = now + Number(body.expires_in);
	if (!exp) exp = jwtExp(token) ?? now + 3600;
	return {
		token,
		exp
	};
}
function jwtExp(token) {
	try {
		const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
		return typeof payload.exp === "number" ? payload.exp : null;
	} catch {
		return null;
	}
}
async function tokenFor(env, user) {
	const now = Math.floor(Date.now() / 1e3);
	if (user.garmin_token_enc && user.garmin_token_exp && user.garmin_token_exp - now > 600) return decrypt(env.ENCRYPTION_KEY, user.garmin_token_enc);
	if (!user.garmin_key_enc) throw new GarminError("Kein Garmin-Schlüssel hinterlegt");
	const { token, exp } = await exchangeKey(env, await decrypt(env.ENCRYPTION_KEY, user.garmin_key_enc));
	await env.DB.prepare("UPDATE users SET garmin_token_enc = ?, garmin_token_exp = ? WHERE id = ?").bind(await encrypt(env.ENCRYPTION_KEY, token), exp, user.id).run();
	return token;
}
async function get(env, token, path) {
	const res = await garminFetch(env.GARMIN_API_BASE + path, { headers: {
		Authorization: `Bearer ${token}`,
		Accept: "application/json"
	} });
	if (res.status === 204 || res.status === 404) return null;
	if (!res.ok) throw new GarminError(`${path.split("?")[0]}: ${res.status}`, res.status);
	const text = await res.text();
	return text ? JSON.parse(text) : null;
}
var num = (...vals) => {
	for (const v of vals) if (typeof v === "number" && Number.isFinite(v)) return v;
	return null;
};
var int = (...vals) => {
	const n = num(...vals);
	return n == null ? null : Math.round(n);
};
var TYPE_MAP = [
	[/trail_running|running|treadmill|track/, "run"],
	[/cycling|biking|ride|virtual_ride|gravel|mountain/, "ride"],
	[/swim/, "swim"],
	[/strength|fitness_equipment|hiit|indoor_cardio/, "strength"],
	[/hiking/, "hike"],
	[/walking/, "walk"]
];
function mapType(typeKey) {
	const k = (typeKey ?? "").toLowerCase();
	for (const [re, t] of TYPE_MAP) if (re.test(k)) return t;
	return "other";
}
function gmtToIso(v) {
	if (typeof v === "number") return new Date(v).toISOString();
	if (typeof v === "string" && v) return new Date(v.includes("T") ? v : v.replace(" ", "T") + "Z").toISOString();
	return null;
}
function mapActivity(a) {
	const id = a.activityId ?? a.id;
	const start = gmtToIso(a.startTimeGMT ?? a.startTimeGmt ?? a.beginTimestamp ?? a.startTimeLocal);
	if (id == null || !start) return null;
	return {
		external_id: String(id),
		type: mapType(a.activityType?.typeKey ?? a.activityTypeDTO?.typeKey ?? a.activityType),
		title: String(a.activityName ?? a.name ?? "Aktivität"),
		device: a.deviceName ?? a.manufacturer ?? null,
		start_time: start,
		duration_s: int(a.duration, a.movingDuration, a.elapsedDuration),
		distance_m: num(a.distance),
		elevation_gain_m: num(a.elevationGain, a.totalElevationGain),
		avg_hr: int(a.averageHR, a.averageHeartRate, a.avgHr),
		calories: int(a.calories)
	};
}
function mapSleep(raw) {
	if (!raw) return {};
	const d = raw.dailySleepDTO ?? raw;
	return {
		sleep_s: int(d.sleepTimeSeconds),
		deep_s: int(d.deepSleepSeconds),
		light_s: int(d.lightSleepSeconds),
		rem_s: int(d.remSleepSeconds),
		awake_s: int(d.awakeSleepSeconds),
		sleep_score: int(d.sleepScores?.overall?.value, d.sleepScore, d.overallSleepScore),
		respiration: num(d.averageRespirationValue, d.avgSleepRespiration)
	};
}
function mapHrv(raw) {
	if (!raw) return {};
	const s = raw.hrvSummary ?? raw;
	return {
		hrv_avg: int(s.lastNightAvg, s.weeklyAvg),
		hrv_baseline_low: int(s.baseline?.balancedLow, s.baseline?.lowUpper),
		hrv_baseline_high: int(s.baseline?.balancedUpper)
	};
}
/** Listen nach Kalendertag (steps, stress, body battery) in eine Map date → Werte. */
function byDate(list, pick) {
	const out = /* @__PURE__ */ new Map();
	const arr = Array.isArray(list) ? list : Array.isArray(list?.values) ? list.values : [];
	for (const o of arr) {
		const date = String(o.calendarDate ?? o.date ?? "").slice(0, 10);
		if (date) out.set(date, {
			...out.get(date),
			...pick(o)
		});
	}
	return out;
}
var pickSteps = (o) => ({ steps: int(o.totalSteps, o.steps, o.values?.totalSteps) });
var pickStress = (o) => ({ stress_avg: int(o.values?.overallStressLevel, o.overallStressLevel, o.averageStressLevel) });
function pickBodyBattery(o) {
	const vals = (o.bodyBatteryValuesArray ?? []).map((p) => Array.isArray(p) ? p[1] : null).filter((v) => typeof v === "number");
	return {
		body_battery_high: int(o.highest, o.bodyBatteryHighestValue, vals.length ? Math.max(...vals) : null),
		body_battery_low: int(o.lowest, o.bodyBatteryLowestValue, vals.length ? Math.min(...vals) : null)
	};
}
var METRIC_COLS = [
	"steps",
	"resting_hr",
	"stress_avg",
	"body_battery_high",
	"body_battery_low",
	"hrv_avg",
	"hrv_baseline_low",
	"hrv_baseline_high",
	"sleep_s",
	"sleep_score",
	"deep_s",
	"light_s",
	"rem_s",
	"awake_s",
	"respiration"
];
var ACTIVITY_UPSERT = `INSERT INTO activities (user_id, source, external_id, type, title, device, start_time, duration_s, distance_m, elevation_gain_m, avg_hr, calories)
   VALUES (?, 'garmin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT (user_id, source, external_id) DO UPDATE SET type = excluded.type, title = excluded.title,
     duration_s = excluded.duration_s, distance_m = excluded.distance_m, elevation_gain_m = excluded.elevation_gain_m,
     avg_hr = excluded.avg_hr, calories = excluded.calories`;
/** Eine Seite Aktivitäten (neueste zuerst) holen und als Statements zurückgeben. */
async function activityPage(env, token, userId, from, to, start, limit) {
	const acts = await get(env, token, `/activitylist-service/activities/search/activities?start=${start}&limit=${limit}&startDate=${from}&endDate=${to}`) ?? [];
	const mapped = acts.map(mapActivity).filter((a) => a !== null);
	return {
		stmts: mapped.map((a) => env.DB.prepare(ACTIVITY_UPSERT).bind(userId, a.external_id, a.type, a.title, a.device, a.start_time, a.duration_s, a.distance_m, a.elevation_gain_m, a.avg_hr, a.calories)),
		fetched: Array.isArray(acts) ? acts.length : 0,
		imported: mapped.length
	};
}
/** Tageswerte (Schritte, Stress, Body Battery, Schlaf, HRV, Ruhepuls) für from..to. 3 Abrufe pro Tag plus 3. */
async function dayStmts(env, token, userId, from, to) {
	const [steps, stress, bb] = await Promise.all([
		get(env, token, `/usersummary-service/stats/steps/daily/${from}/${to}`).catch(() => null),
		get(env, token, `/usersummary-service/stats/stress/daily/${from}/${to}`).catch(() => null),
		get(env, token, `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${from}&endDate=${to}`).catch(() => null)
	]);
	const merged = /* @__PURE__ */ new Map();
	const mergeIn = (m) => m.forEach((v, k) => merged.set(k, {
		...merged.get(k),
		...v
	}));
	mergeIn(byDate(steps, pickSteps));
	mergeIn(byDate(stress, pickStress));
	mergeIn(byDate(bb, pickBodyBattery));
	for (let d = from; d <= to; d = addDays(d, 1)) {
		const [sleep, hrv, hr] = await Promise.all([
			get(env, token, `/sleep-service/sleep/dailySleep?date=${d}`).catch(() => null),
			get(env, token, `/hrv-service/hrv/${d}`).catch(() => null),
			get(env, token, `/wellness-service/wellness/dailyHeartRate?date=${d}`).catch(() => null)
		]);
		merged.set(d, {
			...merged.get(d),
			...mapSleep(sleep),
			...mapHrv(hrv),
			resting_hr: int(hr?.restingHeartRate)
		});
	}
	const stmts = [];
	let days = 0;
	for (const [date, m] of merged) {
		const vals = METRIC_COLS.map((c) => m[c] ?? null);
		if (vals.every((v) => v == null)) continue;
		days++;
		stmts.push(env.DB.prepare(`INSERT INTO daily_metrics (user_id, date, ${METRIC_COLS.join(", ")}) VALUES (?, ?, ${METRIC_COLS.map(() => "?").join(", ")})
         ON CONFLICT (user_id, date) DO UPDATE SET ${METRIC_COLS.map((c) => `${c} = COALESCE(excluded.${c}, ${c})`).join(", ")}, updated_at = datetime('now')`).bind(userId, date, ...vals));
	}
	return {
		stmts,
		days
	};
}
async function recordError(env, user, fn) {
	try {
		return await fn();
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		await env.DB.prepare("UPDATE users SET garmin_last_error = ? WHERE id = ?").bind(msg.slice(0, 300), user.id).run();
		throw e;
	}
}
async function syncUser(env, user, days = 3) {
	return recordError(env, user, async () => {
		const token = await tokenFor(env, user);
		const today = isoDate(/* @__PURE__ */ new Date());
		const from = addDays(today, -(days - 1));
		const acts = await activityPage(env, token, user.id, from, today, 0, 50);
		const dm = await dayStmts(env, token, user.id, from, today);
		const stmts = [...acts.stmts, ...dm.stmts];
		stmts.push(env.DB.prepare("UPDATE users SET garmin_last_sync = datetime('now'), garmin_last_error = NULL WHERE id = ?").bind(user.id));
		await env.DB.batch(stmts);
		return {
			activities: acts.imported,
			days: dm.days
		};
	});
}
var ACTIVITY_PAGE = 100;
/**
* Ältere Daten in Häppchen holen, damit jeder Aufruf im Free-Plan bleibt.
* Die App ruft das so lange auf, bis `next` null ist.
* - activities: `cursor` ist der Offset in Garmins Aktivitätenliste (neueste zuerst).
* - days: `cursor` ist das Datum, vor dem die nächsten Tage geholt werden.
*/
async function backfillUser(env, user, kind, cursor) {
	return recordError(env, user, async () => {
		const token = await tokenFor(env, user);
		const today = isoDate(/* @__PURE__ */ new Date());
		if (kind === "activities") {
			const start = typeof cursor === "number" && cursor > 0 ? cursor : 0;
			const page = await activityPage(env, token, user.id, addDays(today, -730), today, start, ACTIVITY_PAGE);
			if (page.stmts.length) await env.DB.batch(page.stmts);
			return {
				imported: page.imported,
				next: page.fetched < ACTIVITY_PAGE ? null : start + ACTIVITY_PAGE
			};
		}
		const oldest = addDays(today, -89);
		const to = addDays(typeof cursor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(cursor) ? cursor : addDays(today, 1), -1);
		if (to < oldest) return {
			imported: 0,
			next: null
		};
		const from = addDays(to, -11) < oldest ? oldest : addDays(to, -11);
		const dm = await dayStmts(env, token, user.id, from, to);
		if (dm.stmts.length) await env.DB.batch(dm.stmts);
		return {
			imported: dm.days,
			next: from <= oldest ? null : from
		};
	});
}
async function syncAll(env) {
	const { results } = await env.DB.prepare("SELECT * FROM users WHERE garmin_key_enc IS NOT NULL").all();
	for (const u of results) try {
		await syncUser(env, u, 2);
	} catch (e) {
		console.error(`Garmin-Sync für Nutzer ${u.id} fehlgeschlagen`, e);
	}
}
// worker/index.ts
var app = new Hono().basePath("/api");
app.use("*", requireUser);
app.onError((err, c) => {
	if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
	if (err instanceof GarminError) {
		console.error("Garmin:", err.message, err.status ?? "");
		return c.json({ error: err.message }, 502);
	}
	console.error(err);
	return c.json({ error: "Serverfehler" }, 500);
});
var HttpError = class extends Error {
	status;
	constructor(status, message) {
		super(message);
		this.status = status;
	}
};
var today = () => isoDate(/* @__PURE__ */ new Date());
var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function str(v, field, max = 200, required = true) {
	if (v == null || v === "") {
		if (required) throw new HttpError(400, `${field} fehlt`);
		return null;
	}
	if (typeof v !== "string") throw new HttpError(400, `${field} ist ungültig`);
	const t = v.trim();
	if (required && !t) throw new HttpError(400, `${field} fehlt`);
	return t.slice(0, max);
}
function date(v, field = "Datum") {
	if (typeof v !== "string" || !DATE_RE.test(v)) throw new HttpError(400, `${field} ist ungültig`);
	return v;
}
function numIn(v, field, min, max) {
	const n = Number(v);
	if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${field} ist ungültig`);
	return n;
}
async function body(c) {
	try {
		const b = await c.req.json();
		return b && typeof b === "object" ? b : {};
	} catch {
		throw new HttpError(400, "Ungültige Anfrage");
	}
}
async function friendIds(db, userId) {
	const { results } = await db.prepare(`SELECT CASE WHEN requester_id = ?1 THEN addressee_id ELSE requester_id END AS id
       FROM friendships WHERE status = 'accepted' AND (requester_id = ?1 OR addressee_id = ?1)`).bind(userId).all();
	return results.map((r) => r.id);
}
/** Ob `viewer` die Kategorie von `owner` sehen darf. */
async function canSee(db, ownerId, viewerId, cat) {
	if (ownerId === viewerId) return true;
	if (!(await friendIds(db, viewerId)).includes(ownerId)) return false;
	const row = await db.prepare("SELECT allowed FROM shares WHERE owner_id = ? AND viewer_id = ? AND category = ?").bind(ownerId, viewerId, cat).first();
	return row ? !!row.allowed : SHARE_DEFAULTS[cat];
}
/** Alle Nutzer, deren Kategorie `viewer` sehen darf (inkl. sich selbst). */
async function visibleOwners(db, viewerId, cat) {
	const friends = await friendIds(db, viewerId);
	if (!friends.length) return [viewerId];
	const { results } = await db.prepare(`SELECT owner_id, allowed FROM shares WHERE viewer_id = ? AND category = ? AND owner_id IN (${friends.map(() => "?").join(",")})`).bind(viewerId, cat, ...friends).all();
	const explicit = new Map(results.map((r) => [r.owner_id, !!r.allowed]));
	return [viewerId, ...friends.filter((f) => explicit.get(f) ?? SHARE_DEFAULTS[cat])];
}
var inList = (ids) => ids.map(() => "?").join(",");
async function usersById(db, ids) {
	if (!ids.length) return /* @__PURE__ */ new Map();
	const { results } = await db.prepare(`SELECT id, name FROM users WHERE id IN (${inList(ids)})`).bind(...ids).all();
	return new Map(results.map((u) => [u.id, u]));
}
app.get("/me", (c) => {
	const u = c.get("user");
	return c.json({
		id: u.id,
		email: u.email,
		name: u.name,
		inviteCode: u.invite_code,
		garmin: {
			connected: !!u.garmin_key_enc,
			lastSync: u.garmin_last_sync,
			lastError: u.garmin_last_error
		}
	});
});
app.patch("/me", async (c) => {
	const name = str((await body(c)).name, "Name", 40);
	await c.env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, c.get("user").id).run();
	return c.json({ ok: true });
});
app.put("/me/garmin", async (c) => {
	const key = str((await body(c)).apiKey, "Garmin-Schlüssel", 2e3);
	const u = c.get("user");
	const { token, exp } = await exchangeKey(c.env, key);
	await c.env.DB.prepare("UPDATE users SET garmin_key_enc = ?, garmin_token_enc = ?, garmin_token_exp = ?, garmin_last_error = NULL WHERE id = ?").bind(await encrypt(c.env.ENCRYPTION_KEY, key), await encrypt(c.env.ENCRYPTION_KEY, token), exp, u.id).run();
	const fresh = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(u.id).first();
	const result = await syncUser(c.env, fresh, 7).catch((e) => ({ error: String(e?.message ?? e) }));
	return c.json({
		ok: true,
		sync: result
	});
});
app.delete("/me/garmin", async (c) => {
	await c.env.DB.prepare("UPDATE users SET garmin_key_enc = NULL, garmin_token_enc = NULL, garmin_token_exp = NULL WHERE id = ?").bind(c.get("user").id).run();
	return c.json({ ok: true });
});
app.post("/me/garmin/sync", async (c) => {
	const u = c.get("user");
	if (!u.garmin_key_enc) throw new HttpError(400, "Garmin ist nicht verbunden");
	return c.json(await syncUser(c.env, u, 3));
});
app.post("/me/garmin/backfill", async (c) => {
	const u = c.get("user");
	if (!u.garmin_key_enc) throw new HttpError(400, "Garmin ist nicht verbunden");
	const b = await body(c);
	const kind = b.kind === "days" ? "days" : "activities";
	const cursor = typeof b.cursor === "number" || typeof b.cursor === "string" ? b.cursor : null;
	const r = await backfillUser(c.env, u, kind, cursor);
	if (r.next === null) await c.env.DB.prepare("UPDATE users SET garmin_last_sync = datetime('now'), garmin_last_error = NULL WHERE id = ?").bind(u.id).run();
	return c.json(r);
});
app.get("/friends", async (c) => {
	const u = c.get("user");
	const db = c.env.DB;
	const { results } = await db.prepare(`SELECT f.id AS fid, f.status, f.requester_id, u.id, u.name, u.garmin_key_enc IS NOT NULL AS garmin
       FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id = ?1 THEN f.addressee_id ELSE f.requester_id END
       WHERE f.requester_id = ?1 OR f.addressee_id = ?1`).bind(u.id).all();
	const { results: shares } = await db.prepare("SELECT viewer_id, category, allowed FROM shares WHERE owner_id = ?").bind(u.id).all();
	const shareMap = (viewer) => Object.fromEntries(SHARE_CATEGORIES.map((cat) => {
		const r = shares.find((s) => s.viewer_id === viewer && s.category === cat);
		return [cat, r ? !!r.allowed : SHARE_DEFAULTS[cat]];
	}));
	return c.json({
		inviteCode: u.invite_code,
		friends: results.filter((r) => r.status === "accepted").map((r) => ({
			id: r.id,
			name: r.name,
			garmin: !!r.garmin,
			shares: shareMap(r.id)
		})),
		incoming: results.filter((r) => r.status === "pending" && r.requester_id !== u.id).map((r) => ({
			id: r.id,
			name: r.name
		})),
		outgoing: results.filter((r) => r.status === "pending" && r.requester_id === u.id).map((r) => ({
			id: r.id,
			name: r.name
		}))
	});
});
app.post("/friends/request", async (c) => {
	const code = str((await body(c)).code, "Code", 20).toUpperCase();
	const u = c.get("user");
	const other = await c.env.DB.prepare("SELECT id, name FROM users WHERE invite_code = ?").bind(code).first();
	if (!other) throw new HttpError(404, "Diesen Code gibt es nicht");
	if (other.id === u.id) throw new HttpError(400, "Das ist dein eigener Code");
	const existing = await c.env.DB.prepare("SELECT * FROM friendships WHERE (requester_id = ?1 AND addressee_id = ?2) OR (requester_id = ?2 AND addressee_id = ?1)").bind(u.id, other.id).first();
	if (existing) {
		if (existing.status === "pending" && existing.requester_id === other.id) {
			await c.env.DB.prepare("UPDATE friendships SET status = 'accepted' WHERE id = ?").bind(existing.id).run();
			return c.json({
				ok: true,
				status: "accepted",
				name: other.name
			});
		}
		return c.json({
			ok: true,
			status: existing.status,
			name: other.name
		});
	}
	await c.env.DB.prepare("INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'pending')").bind(u.id, other.id).run();
	return c.json({
		ok: true,
		status: "pending",
		name: other.name
	});
});
app.post("/friends/:id/accept", async (c) => {
	const other = Number(c.req.param("id"));
	if (!(await c.env.DB.prepare("UPDATE friendships SET status = 'accepted' WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'").bind(other, c.get("user").id).run()).meta.changes) throw new HttpError(404, "Keine offene Anfrage");
	return c.json({ ok: true });
});
app.delete("/friends/:id", async (c) => {
	const other = Number(c.req.param("id"));
	const me = c.get("user").id;
	await c.env.DB.batch([
		c.env.DB.prepare("DELETE FROM friendships WHERE (requester_id = ?1 AND addressee_id = ?2) OR (requester_id = ?2 AND addressee_id = ?1)").bind(me, other),
		c.env.DB.prepare("DELETE FROM shares WHERE (owner_id = ?1 AND viewer_id = ?2) OR (owner_id = ?2 AND viewer_id = ?1)").bind(me, other),
		c.env.DB.prepare("DELETE FROM plan_members WHERE user_id = ?2 AND plan_id IN (SELECT id FROM plans WHERE owner_id = ?1)").bind(me, other),
		c.env.DB.prepare("DELETE FROM plan_members WHERE user_id = ?1 AND plan_id IN (SELECT id FROM plans WHERE owner_id = ?2)").bind(me, other)
	]);
	return c.json({ ok: true });
});
app.put("/friends/:id/shares", async (c) => {
	const other = Number(c.req.param("id"));
	const b = await body(c);
	const cat = b.category;
	if (!SHARE_CATEGORIES.includes(cat)) throw new HttpError(400, "Kategorie ist ungültig");
	const me = c.get("user").id;
	if (!(await friendIds(c.env.DB, me)).includes(other)) throw new HttpError(404, "Nicht befreundet");
	await c.env.DB.prepare("INSERT INTO shares (owner_id, viewer_id, category, allowed) VALUES (?, ?, ?, ?) ON CONFLICT (owner_id, viewer_id, category) DO UPDATE SET allowed = excluded.allowed").bind(me, other, cat, b.allowed ? 1 : 0).run();
	return c.json({ ok: true });
});
app.get("/feed", async (c) => {
	const me = c.get("user").id;
	const db = c.env.DB;
	const owners = await visibleOwners(db, me, "activities");
	const since = addDays(today(), -30);
	const { results: acts } = await db.prepare(`SELECT * FROM activities WHERE user_id IN (${inList(owners)}) AND start_time >= ? ORDER BY start_time DESC LIMIT 60`).bind(...owners, since).all();
	const ids = acts.map((a) => a.id);
	const users = await usersById(db, owners);
	let reactions = [];
	let comments = [];
	if (ids.length) {
		reactions = (await db.prepare(`SELECT * FROM reactions WHERE activity_id IN (${inList(ids)})`).bind(...ids).all()).results;
		comments = (await db.prepare(`SELECT * FROM comments WHERE activity_id IN (${inList(ids)}) ORDER BY created_at`).bind(...ids).all()).results;
	}
	const more = await usersById(db, [...new Set(comments.map((x) => x.user_id))].filter((id) => !users.has(id)));
	const nameOf = (id) => users.get(id)?.name ?? more.get(id)?.name ?? "Jemand";
	const lastWeekStart = addDays(weekStart(today()), -7);
	const lastWeekEnd = addDays(lastWeekStart, 6);
	const { results: weekActs } = await db.prepare(`SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id IN (${inList(owners)}) AND start_time >= ? AND start_time < ?`).bind(...owners, lastWeekStart, addDays(lastWeekEnd, 1)).all();
	const km = sumBy(weekActs, lastWeekStart, lastWeekEnd, "distance_m");
	const hm = sumBy(weekActs, lastWeekStart, lastWeekEnd, "elevation_gain_m");
	const totalKm = [...km.values()].reduce((a, b) => a + b, 0) / 1e3;
	const topKm = leaderboard(owners, km)[0];
	const topHm = leaderboard(owners, hm)[0];
	return c.json({
		recap: weekActs.length ? {
			from: lastWeekStart,
			to: lastWeekEnd,
			totalKm: Math.round(totalKm),
			count: weekActs.length,
			topKm: topKm && topKm.value > 0 ? {
				name: nameOf(topKm.user_id),
				km: Math.round(topKm.value / 1e3)
			} : null,
			topHm: topHm && topHm.value > 0 ? {
				name: nameOf(topHm.user_id),
				hm: Math.round(topHm.value)
			} : null
		} : null,
		activities: acts.map((a) => ({
			id: a.id,
			user: {
				id: a.user_id,
				name: nameOf(a.user_id)
			},
			mine: a.user_id === me,
			source: a.source,
			type: a.type,
			title: a.title,
			device: a.device,
			startTime: a.start_time,
			durationS: a.duration_s,
			distanceM: a.distance_m,
			elevationM: a.elevation_gain_m,
			avgHr: a.avg_hr,
			route: a.route ? JSON.parse(a.route) : null,
			reactions: [
				"kudos",
				"strong",
				"respect"
			].map((kind) => ({
				kind,
				count: reactions.filter((r) => r.activity_id === a.id && r.kind === kind).length,
				mine: reactions.some((r) => r.activity_id === a.id && r.kind === kind && r.user_id === me)
			})),
			comments: comments.filter((x) => x.activity_id === a.id).map((x) => ({
				id: x.id,
				name: nameOf(x.user_id),
				mine: x.user_id === me,
				text: x.text
			}))
		}))
	});
});
async function visibleActivity(c, id) {
	const a = await c.env.DB.prepare("SELECT * FROM activities WHERE id = ?").bind(id).first();
	if (!a || !await canSee(c.env.DB, a.user_id, c.get("user").id, "activities")) throw new HttpError(404, "Aktivität nicht gefunden");
	return a;
}
app.post("/activities", async (c) => {
	const b = await body(c);
	const me = c.get("user").id;
	const type = str(b.type, "Art", 20);
	if (![
		"run",
		"ride",
		"swim",
		"strength",
		"walk",
		"hike",
		"other"
	].includes(type)) throw new HttpError(400, "Art ist ungültig");
	const start = new Date(String(b.startTime));
	if (isNaN(start.getTime())) throw new HttpError(400, "Startzeit ist ungültig");
	let route = null;
	if (Array.isArray(b.route) && b.route.length > 1) {
		const pts = b.route.filter((p) => Array.isArray(p) && p.length >= 2 && typeof p[0] === "number" && typeof p[1] === "number").map(([la, lo]) => [la, lo]);
		route = JSON.stringify(simplifyRoute(pts, 200));
	}
	const source = b.source === "upload" ? "upload" : "manual";
	const res = await c.env.DB.prepare(`INSERT INTO activities (user_id, source, external_id, type, title, device, start_time, duration_s, distance_m, elevation_gain_m, avg_hr, route)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).bind(me, source, crypto.randomUUID(), type, str(b.title, "Titel", 120), str(b.device, "Gerät", 60, false), start.toISOString(), b.durationS == null ? null : Math.round(numIn(b.durationS, "Dauer", 0, 604800)), b.distanceM == null ? null : numIn(b.distanceM, "Distanz", 0, 2e6), b.elevationM == null ? null : numIn(b.elevationM, "Höhenmeter", 0, 2e4), b.avgHr == null ? null : Math.round(numIn(b.avgHr, "Puls", 20, 250)), route).first();
	return c.json({ id: res.id });
});
app.delete("/activities/:id", async (c) => {
	if (!(await c.env.DB.prepare("DELETE FROM activities WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run()).meta.changes) throw new HttpError(404, "Aktivität nicht gefunden");
	return c.json({ ok: true });
});
app.post("/activities/:id/reactions", async (c) => {
	const a = await visibleActivity(c, Number(c.req.param("id")));
	const b = await body(c);
	const kind = String(b.kind);
	if (![
		"kudos",
		"strong",
		"respect"
	].includes(kind)) throw new HttpError(400, "Reaktion ist ungültig");
	const me = c.get("user").id;
	const del = await c.env.DB.prepare("DELETE FROM reactions WHERE activity_id = ? AND user_id = ? AND kind = ?").bind(a.id, me, kind).run();
	if (!del.meta.changes) await c.env.DB.prepare("INSERT INTO reactions (activity_id, user_id, kind) VALUES (?, ?, ?)").bind(a.id, me, kind).run();
	return c.json({
		ok: true,
		on: !del.meta.changes
	});
});
app.post("/activities/:id/comments", async (c) => {
	const a = await visibleActivity(c, Number(c.req.param("id")));
	const b = await body(c);
	await c.env.DB.prepare("INSERT INTO comments (activity_id, user_id, text) VALUES (?, ?, ?)").bind(a.id, c.get("user").id, str(b.text, "Kommentar", 500)).run();
	return c.json({ ok: true });
});
app.delete("/comments/:id", async (c) => {
	await c.env.DB.prepare("DELETE FROM comments WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
	return c.json({ ok: true });
});
async function metricsFor(db, userId, days) {
	const { results } = await db.prepare("SELECT * FROM daily_metrics WHERE user_id = ? AND date >= ? ORDER BY date").bind(userId, addDays(today(), -(days - 1))).all();
	return results;
}
app.get("/health", async (c) => {
	const me = c.get("user").id;
	const metrics = await metricsFor(c.env.DB, me, 56);
	const latest = metrics.length ? metrics[metrics.length - 1] : null;
	const hrvHist = metrics.slice(-15, -1).map((m) => m.hrv_avg ?? 0);
	const { results: acts } = await c.env.DB.prepare("SELECT start_time, distance_m, type FROM activities WHERE user_id = ? AND type = 'run' AND start_time >= ?").bind(me, addDays(weekStart(today()), -49)).all();
	const weeks = Array.from({ length: 8 }, (_, i) => {
		const from = addDays(weekStart(today()), -7 * (7 - i));
		const to = addDays(from, 6);
		return {
			from,
			km: Math.round(acts.filter((a) => a.start_time.slice(0, 10) >= from && a.start_time.slice(0, 10) <= to).reduce((s, a) => s + (a.distance_m ?? 0), 0) / 100) / 10
		};
	});
	return c.json({
		latest,
		recovery: recovery(latest, hrvHist),
		nights: metrics.slice(-7),
		weeks
	});
});
app.get("/users/:id", async (c) => {
	const id = Number(c.req.param("id"));
	const me = c.get("user").id;
	const db = c.env.DB;
	if (id !== me && !(await friendIds(db, me)).includes(id)) throw new HttpError(404, "Nicht gefunden");
	const u = await db.prepare("SELECT id, name, garmin_key_enc IS NOT NULL AS garmin FROM users WHERE id = ?").bind(id).first();
	const see = Object.fromEntries(await Promise.all(SHARE_CATEGORIES.map(async (cat) => [cat, await canSee(db, id, me, cat)])));
	const year = today().slice(0, 4);
	const out = {
		id,
		name: u.name,
		garmin: !!u.garmin,
		visible: see
	};
	if (see.activities) {
		const { results: acts } = await db.prepare("SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id = ?").bind(id).all();
		const metrics = see.garmin || see.sleep ? await metricsFor(db, id, 365) : [];
		const yearActs = acts.filter((a) => a.start_time.startsWith(year));
		out.stats = {
			yearKm: Math.round(yearActs.reduce((s, a) => s + (a.distance_m ?? 0), 0) / 1e3),
			yearCount: yearActs.length,
			streak: streak(activeDays(acts, metrics), today())
		};
		out.best = bestEfforts(acts);
		out.badges = badges(acts, metrics);
	}
	if (see.garmin || see.sleep) {
		const m = await metricsFor(db, id, 15);
		const latest = m.length ? m[m.length - 1] : null;
		out.health = {
			recovery: see.garmin ? recovery(latest, m.slice(0, -1).map((x) => x.hrv_avg ?? 0)) : null,
			latest: latest && {
				date: latest.date,
				...see.garmin ? {
					steps: latest.steps,
					resting_hr: latest.resting_hr,
					body_battery_high: latest.body_battery_high,
					hrv_avg: latest.hrv_avg
				} : {},
				...see.sleep ? {
					sleep_s: latest.sleep_s,
					sleep_score: latest.sleep_score
				} : {}
			}
		};
	}
	if (see.plan) {
		const ws = weekStart(today());
		out.sessions = (await db.prepare("SELECT id, date, kind, title, detail, done FROM sessions WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date").bind(id, ws, addDays(ws, 6)).all()).results;
	}
	if (see.strength) out.exercises = (await db.prepare("SELECT date, name, sets, reps, weight_kg, done_sets FROM exercises WHERE user_id = ? AND date >= ? ORDER BY date DESC LIMIT 20").bind(id, addDays(today(), -14)).all()).results;
	return c.json(out);
});
app.get("/plan", async (c) => {
	const me = c.get("user").id;
	const db = c.env.DB;
	const ws = weekStart(c.req.query("week") && DATE_RE.test(c.req.query("week")) ? c.req.query("week") : today());
	const we = addDays(ws, 6);
	const { results: sessions } = await db.prepare("SELECT * FROM sessions WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date, id").bind(me, ws, we).all();
	const { results: plans } = await db.prepare(`SELECT p.* FROM plans p WHERE p.owner_id = ?1
       UNION SELECT p.* FROM plans p JOIN plan_members m ON m.plan_id = p.id WHERE m.user_id = ?1 ORDER BY id DESC`).bind(me).all();
	const planOut = [];
	for (const p of plans) {
		const { results: members } = await db.prepare(`SELECT u.id, u.name FROM users u WHERE u.id = ?1 OR u.id IN (SELECT user_id FROM plan_members WHERE plan_id = ?2)`).bind(p.owner_id, p.id).all();
		const { results: prog } = await db.prepare("SELECT user_id, COUNT(*) AS total, SUM(done) AS done FROM sessions WHERE plan_id = ? AND date >= ? AND date <= ? GROUP BY user_id").bind(p.id, ws, we).all();
		planOut.push({
			...p,
			mine: p.owner_id === me,
			members: members.map((m) => {
				const pr = prog.find((x) => x.user_id === m.id);
				return {
					id: m.id,
					name: m.name,
					done: pr?.done ?? 0,
					total: pr?.total ?? 0
				};
			})
		});
	}
	const metrics = await metricsFor(db, me, 15);
	const coach = coachSuggestion(today(), metrics, sessions, metrics.slice(0, -1).map((m) => m.hrv_avg ?? 0));
	return c.json({
		weekStart: ws,
		sessions,
		plans: planOut,
		coach
	});
});
app.post("/sessions", async (c) => {
	const b = await body(c);
	const me = c.get("user").id;
	let planId = null;
	if (b.planId != null) {
		planId = Number(b.planId);
		if (!await c.env.DB.prepare("SELECT 1 FROM plans WHERE id = ?1 AND (owner_id = ?2 OR id IN (SELECT plan_id FROM plan_members WHERE user_id = ?2))").bind(planId, me).first()) throw new HttpError(404, "Plan nicht gefunden");
	}
	const r = await c.env.DB.prepare("INSERT INTO sessions (user_id, plan_id, date, kind, title, detail) VALUES (?, ?, ?, ?, ?, ?) RETURNING id").bind(me, planId, date(b.date), str(b.kind, "Art", 20), str(b.title, "Titel", 120), str(b.detail, "Details", 300, false)).first();
	return c.json({ id: r.id });
});
app.patch("/sessions/:id", async (c) => {
	const b = await body(c);
	const sets = [];
	const vals = [];
	if ("done" in b) sets.push("done = ?"), vals.push(b.done ? 1 : 0);
	if ("title" in b) sets.push("title = ?"), vals.push(str(b.title, "Titel", 120));
	if ("detail" in b) sets.push("detail = ?"), vals.push(str(b.detail, "Details", 300, false));
	if ("date" in b) sets.push("date = ?"), vals.push(date(b.date));
	if ("kind" in b) sets.push("kind = ?"), vals.push(str(b.kind, "Art", 20));
	if (!sets.length) throw new HttpError(400, "Nichts zu ändern");
	if (!(await c.env.DB.prepare(`UPDATE sessions SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`).bind(...vals, Number(c.req.param("id")), c.get("user").id).run()).meta.changes) throw new HttpError(404, "Einheit nicht gefunden");
	return c.json({ ok: true });
});
app.delete("/sessions/:id", async (c) => {
	await c.env.DB.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
	return c.json({ ok: true });
});
app.post("/coach/apply", async (c) => {
	const me = c.get("user").id;
	const db = c.env.DB;
	const ws = weekStart(today());
	const { results: sessions } = await db.prepare("SELECT * FROM sessions WHERE user_id = ? AND date >= ? AND date <= ?").bind(me, ws, addDays(ws, 13)).all();
	const metrics = await metricsFor(db, me, 15);
	const s = coachSuggestion(today(), metrics, sessions, metrics.slice(0, -1).map((m) => m.hrv_avg ?? 0));
	if (!s) throw new HttpError(409, "Gerade gibt es keinen Vorschlag");
	const planId = sessions.find((x) => x.id === s.sessionId)?.plan_id ?? null;
	await db.batch([db.prepare("UPDATE sessions SET date = ?, coach_note = 'vom Coach verschoben' WHERE id = ? AND user_id = ?").bind(s.moveTo, s.sessionId, me), db.prepare("INSERT INTO sessions (user_id, plan_id, date, kind, title, detail, coach_note) VALUES (?, ?, ?, ?, ?, ?, 'vom Coach eingefügt')").bind(me, planId, s.easy.date, s.easy.kind, s.easy.title, s.easy.detail)]);
	return c.json({ ok: true });
});
app.post("/plans", async (c) => {
	const b = await body(c);
	const me = c.get("user").id;
	const members = Array.isArray(b.memberIds) ? b.memberIds.map(Number) : [];
	const friends = await friendIds(c.env.DB, me);
	if (members.some((m) => !friends.includes(m))) throw new HttpError(400, "Nur Freunde können mitmachen");
	const p = await c.env.DB.prepare("INSERT INTO plans (owner_id, title, goal, goal_date) VALUES (?, ?, ?, ?) RETURNING id").bind(me, str(b.title, "Titel", 120), str(b.goal, "Ziel", 200, false), b.goalDate ? date(b.goalDate, "Zieldatum") : null).first();
	if (members.length) await c.env.DB.batch(members.map((m) => c.env.DB.prepare("INSERT INTO plan_members (plan_id, user_id) VALUES (?, ?)").bind(p.id, m)));
	return c.json({ id: p.id });
});
app.delete("/plans/:id", async (c) => {
	const id = Number(c.req.param("id"));
	const me = c.get("user").id;
	if (!(await c.env.DB.prepare("DELETE FROM plans WHERE id = ? AND owner_id = ?").bind(id, me).run()).meta.changes) await c.env.DB.prepare("DELETE FROM plan_members WHERE plan_id = ? AND user_id = ?").bind(id, me).run();
	return c.json({ ok: true });
});
var MEETUP_KINDS = [
	"run",
	"strength",
	"ride",
	"swim",
	"mobility",
	"walk",
	"hike",
	"other"
];
var TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Termine von mir und meinen Freunden ab heute (bzw. ab `from`). */
app.get("/meetups", async (c) => {
	const me = c.get("user").id;
	const db = c.env.DB;
	const from = c.req.query("from") && DATE_RE.test(c.req.query("from")) ? c.req.query("from") : today();
	const owners = [me, ...await friendIds(db, me)];
	const { results } = await db.prepare(`SELECT * FROM meetups WHERE creator_id IN (${inList(owners)}) AND date >= ? ORDER BY date, COALESCE(time, '99:99'), id LIMIT 100`).bind(...owners, from).all();
	const ids = results.map((m) => m.id);
	const parts = ids.length ? (await db.prepare(`SELECT meetup_id, user_id FROM meetup_participants WHERE meetup_id IN (${inList(ids)})`).bind(...ids).all()).results : [];
	const users = await usersById(db, [.../* @__PURE__ */ new Set([...results.map((m) => m.creator_id), ...parts.map((p) => p.user_id)])]);
	return c.json({ meetups: results.map((m) => {
		const people = [m.creator_id, ...parts.filter((p) => p.meetup_id === m.id && p.user_id !== m.creator_id).map((p) => p.user_id)];
		return {
			...m,
			mine: m.creator_id === me,
			creator: users.get(m.creator_id)?.name ?? "?",
			joined: people.includes(me),
			participants: people.filter((id) => id === me || owners.includes(id)).map((id) => ({
				id,
				name: users.get(id)?.name ?? "?"
			})),
			others: people.filter((id) => id !== me && !owners.includes(id)).length
		};
	}) });
});
app.post("/meetups", async (c) => {
	const b = await body(c);
	const me = c.get("user").id;
	const d = date(b.date);
	if (d < today()) throw new HttpError(400, "Der Termin liegt in der Vergangenheit");
	const time = b.time ? String(b.time) : null;
	if (time && !TIME_RE.test(time)) throw new HttpError(400, "Uhrzeit ist ungültig");
	const kind = MEETUP_KINDS.includes(String(b.kind)) ? String(b.kind) : "other";
	const m = await c.env.DB.prepare("INSERT INTO meetups (creator_id, date, time, kind, title, place, note) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id").bind(me, d, time, kind, str(b.title, "Titel", 120), str(b.place, "Ort", 120, false), str(b.note, "Notiz", 300, false)).first();
	return c.json({ id: m.id });
});
async function visibleMeetup(db, me, id) {
	const m = await db.prepare("SELECT * FROM meetups WHERE id = ?").bind(id).first();
	if (!m || m.creator_id !== me && !(await friendIds(db, me)).includes(m.creator_id)) throw new HttpError(404, "Termin nicht gefunden");
	return m;
}
app.post("/meetups/:id/join", async (c) => {
	const me = c.get("user").id;
	const m = await visibleMeetup(c.env.DB, me, Number(c.req.param("id")));
	if (m.creator_id !== me) await c.env.DB.prepare("INSERT OR IGNORE INTO meetup_participants (meetup_id, user_id) VALUES (?, ?)").bind(m.id, me).run();
	return c.json({ ok: true });
});
app.delete("/meetups/:id/join", async (c) => {
	const me = c.get("user").id;
	await c.env.DB.prepare("DELETE FROM meetup_participants WHERE meetup_id = ? AND user_id = ?").bind(Number(c.req.param("id")), me).run();
	return c.json({ ok: true });
});
app.delete("/meetups/:id", async (c) => {
	if (!(await c.env.DB.prepare("DELETE FROM meetups WHERE id = ? AND creator_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run()).meta.changes) throw new HttpError(404, "Nur wer den Termin angelegt hat, kann ihn löschen");
	return c.json({ ok: true });
});
app.get("/exercises", async (c) => {
	const d = c.req.query("date") && DATE_RE.test(c.req.query("date")) ? c.req.query("date") : today();
	const { results } = await c.env.DB.prepare("SELECT * FROM exercises WHERE user_id = ? AND date = ? ORDER BY id").bind(c.get("user").id, d).all();
	const { results: recent } = await c.env.DB.prepare("SELECT name, MAX(weight_kg) AS best_kg, MAX(date) AS last FROM exercises WHERE user_id = ? GROUP BY name ORDER BY last DESC LIMIT 20").bind(c.get("user").id).all();
	return c.json({
		date: d,
		exercises: results,
		recent
	});
});
app.post("/exercises", async (c) => {
	const b = await body(c);
	const r = await c.env.DB.prepare("INSERT INTO exercises (user_id, date, name, sets, reps, weight_kg) VALUES (?, ?, ?, ?, ?, ?) RETURNING id").bind(c.get("user").id, date(b.date), str(b.name, "Übung", 80), Math.round(numIn(b.sets, "Sätze", 1, 30)), Math.round(numIn(b.reps, "Wiederholungen", 1, 500)), numIn(b.weightKg ?? 0, "Gewicht", 0, 1e3)).first();
	return c.json({ id: r.id });
});
app.patch("/exercises/:id", async (c) => {
	const b = await body(c);
	const sets = [];
	const vals = [];
	if ("doneSets" in b) sets.push("done_sets = ?"), vals.push(Math.round(numIn(b.doneSets, "Sätze", 0, 30)));
	if ("sets" in b) sets.push("sets = ?"), vals.push(Math.round(numIn(b.sets, "Sätze", 1, 30)));
	if ("reps" in b) sets.push("reps = ?"), vals.push(Math.round(numIn(b.reps, "Wiederholungen", 1, 500)));
	if ("weightKg" in b) sets.push("weight_kg = ?"), vals.push(numIn(b.weightKg, "Gewicht", 0, 1e3));
	if (!sets.length) throw new HttpError(400, "Nichts zu ändern");
	await c.env.DB.prepare(`UPDATE exercises SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`).bind(...vals, Number(c.req.param("id")), c.get("user").id).run();
	return c.json({ ok: true });
});
app.delete("/exercises/:id", async (c) => {
	await c.env.DB.prepare("DELETE FROM exercises WHERE id = ? AND user_id = ?").bind(Number(c.req.param("id")), c.get("user").id).run();
	return c.json({ ok: true });
});
app.get("/challenges", async (c) => {
	const me = c.get("user").id;
	const db = c.env.DB;
	const actOwners = await visibleOwners(db, me, "activities");
	const sleepOwners = await visibleOwners(db, me, "sleep");
	const t = today();
	const ws = weekStart(t);
	const ms = monthStart(t);
	const from = ws < ms ? ws : ms;
	const { results: acts } = await db.prepare(`SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id IN (${inList(actOwners)}) AND start_time >= ?`).bind(...actOwners, from).all();
	const { results: sleep } = await db.prepare(`SELECT user_id, AVG(sleep_score) AS score, AVG(sleep_s) AS secs FROM daily_metrics WHERE user_id IN (${inList(sleepOwners)}) AND date >= ? AND sleep_s IS NOT NULL GROUP BY user_id`).bind(...sleepOwners, ws).all();
	const users = await usersById(db, [.../* @__PURE__ */ new Set([...actOwners, ...sleepOwners])]);
	const named = (l) => l.map((x) => ({
		id: x.user_id,
		name: users.get(x.user_id)?.name ?? "?",
		value: x.value,
		me: x.user_id === me
	}));
	const { results: myActs } = await db.prepare("SELECT user_id, type, start_time, duration_s, distance_m, elevation_gain_m FROM activities WHERE user_id = ?").bind(me).all();
	const myMetrics = await metricsFor(db, me, 400);
	const sleepGood = new Set(myMetrics.filter((m) => (m.sleep_s ?? 0) >= 25200).map((m) => m.date));
	const planDays = await db.prepare("SELECT date, MIN(done) AS all_done FROM sessions WHERE user_id = ? GROUP BY date").bind(me).all();
	return c.json({
		challenges: [
			{
				id: "km",
				title: "Kilometer-Duell",
				sub: "Diese Woche, alle Sportarten",
				unit: "km",
				rows: named(leaderboard(actOwners, sumBy(acts, ws, addDays(ws, 6), "distance_m"))).map((r) => ({
					...r,
					value: Math.round(r.value / 100) / 10
				}))
			},
			{
				id: "hm",
				title: "Höhenmeter im Monat",
				sub: "Seit dem 1., alle Sportarten",
				unit: "hm",
				rows: named(leaderboard(actOwners, sumBy(acts, ms, t, "elevation_gain_m"))).map((r) => ({
					...r,
					value: Math.round(r.value)
				}))
			},
			{
				id: "sleep",
				title: "Schlaf-Challenge",
				sub: "Ø Schlafscore diese Woche (nur wer Schlaf teilt)",
				unit: "Punkte",
				rows: named(leaderboard(sleepOwners, new Map(sleep.map((s) => [s.user_id, Math.round(s.score ?? s.secs / 28800 * 90)])))).filter((r) => sleep.some((s) => s.user_id === r.id))
			}
		],
		streaks: [
			{
				id: "active",
				label: "Tage aktiv",
				days: streak(activeDays(myActs, myMetrics), t)
			},
			{
				id: "sleep",
				label: "Nächte über 7 h",
				days: streak(sleepGood, t)
			},
			{
				id: "plan",
				label: "Tage Plan erfüllt",
				days: streak(new Set(planDays.results.filter((d) => d.all_done).map((d) => d.date)), t)
			}
		],
		badges: badges(myActs, myMetrics),
		best: bestEfforts(myActs)
	});
});
// \0virtual:cloudflare/worker-entry
var worker_entry_default = {
	fetch: app.fetch,
	async scheduled(_event, env, ctx) {
		ctx.waitUntil(syncAll(env));
	}
};
export { worker_entry_default as default };
