import { Outlet } from "react-router";

export default function Layout() {
	return (
		<>
			<div>Welcome to Layout!</div>
			<Outlet />
		</>
	);
}
