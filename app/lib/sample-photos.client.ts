/**
 * Turns the demo's drawn receipts into photos, for trying `/upload` where there
 * are no real ones to use: a preview, or a dev server.
 */
export function samplePhotos(addresses: readonly string[]): Promise<File[]> {
	return Promise.all(addresses.map(photograph));
}

async function photograph(address: string): Promise<File> {
	const drawing = new Image();
	drawing.src = address;
	await drawing.decode();
	const canvas = document.createElement("canvas");
	const scale = 2;
	canvas.width = drawing.naturalWidth * scale;
	canvas.height = drawing.naturalHeight * scale;
	canvas
		.getContext("2d")
		?.drawImage(drawing, 0, 0, canvas.width, canvas.height);
	const picture = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(resolve, "image/jpeg", 0.85),
	);
	if (!picture) throw new Error("This browser can't draw the sample photos.");
	const name = `${address.slice(address.lastIndexOf("/") + 1)}.jpg`;
	return new File([picture], name, { type: "image/jpeg", lastModified: 1 });
}
