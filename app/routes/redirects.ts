import { redirect } from "react-router";

// /admin and /staff: the addresses people guess. Both go to the dashboard,
// which asks for a PIN first.
export function loader() {
  return redirect("/dashboard");
}
