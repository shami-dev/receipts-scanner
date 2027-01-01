import { useOutletContext } from "react-router";

/** What the account pages share while going from one to the other. */
export type AuthPages = {
	/** The email typed on one page, which the next one starts with. */
	email: string;
	onEmail: (email: string) => void;
	/** Another of these pages was open before, so this one is printed anew. */
	isNext: boolean;
};

export const useAuthPages = () => useOutletContext<AuthPages>();
