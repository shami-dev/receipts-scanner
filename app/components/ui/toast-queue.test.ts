import { describe, expect, it, vi } from "vitest";
import {
	joinToastQueue,
	type QueuedToast,
	subscribeToToasts,
	toastQueue,
} from "./toast-queue";

const toast = (id: string, patient = false): QueuedToast => ({
	id,
	tone: "neutral",
	patient,
});
const order = () => toastQueue().map(({ id }) => id);

describe("toast queue", () => {
	it("shows the newest first and the email notice last", () => {
		const leave = [
			joinToastQueue(toast("mail", true)),
			joinToastQueue(toast("saved")),
			joinToastQueue(toast("failed")),
		];
		expect(order()).toEqual(["failed", "saved", "mail"]);
		leave[2]?.();
		expect(order()).toEqual(["saved", "mail"]);
		for (const done of leave) done();
		expect(order()).toEqual([]);
	});

	it("tells its listeners about every change", () => {
		const listener = vi.fn();
		const stop = subscribeToToasts(listener);
		const leave = joinToastQueue(toast("saved"));
		leave();
		expect(listener).toHaveBeenCalledTimes(2);
		stop();
		joinToastQueue(toast("late"))();
		expect(listener).toHaveBeenCalledTimes(2);
	});
});
