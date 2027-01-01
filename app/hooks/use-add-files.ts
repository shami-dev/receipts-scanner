import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router";
import { leavePickedFiles } from "~/lib/picked-files";

/** Hands picked or dropped files to `/upload`, and goes there. */
export function useAddFiles(): (files: readonly File[]) => void {
	const navigate = useNavigate();
	const { pathname } = useLocation();
	return useCallback(
		(files) => {
			if (files.length === 0) return;
			leavePickedFiles(files);
			// Already there, the page hears of them by itself.
			if (pathname !== "/upload") void navigate("/upload");
		},
		[navigate, pathname],
	);
}
