// Loaded before the app's server in the end-to-end tests (`--import`): sends
// what it asks Cloudinary, OpenAI and Resend to `stand-in.ts`, and lets nothing
// else out. Cloudinary's SDK has no `fetch`; `CLOUDINARY_URL` redirects it.
const standIn = process.env.STAND_IN_URL;
const SERVICES = [
	"api.cloudinary.com",
	"res.cloudinary.com",
	"api.openai.com",
	"api.resend.com",
];
const send = globalThis.fetch;

globalThis.fetch = (input, init) => {
	const url = new URL(input instanceof Request ? input.url : input);
	if (url.hostname === "127.0.0.1" || url.hostname === "localhost") {
		return send(input, init);
	}
	if (!SERVICES.includes(url.hostname)) {
		throw new Error(`The tests don't reach ${url.hostname}`);
	}
	const address = `${standIn}${url.pathname}${url.search}`;
	return input instanceof Request
		? send(new Request(address, input), init)
		: send(address, init);
};
