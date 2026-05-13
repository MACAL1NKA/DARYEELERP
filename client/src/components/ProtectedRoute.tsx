import { Navigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { useSettings } from "../SettingsContext";
import type { ModuleName } from "../SettingsContext";

interface ProtectedRouteProps {
  module: ModuleName;
  children: React.ReactNode;
}

export default function ProtectedRoute({
  module,
  children,
}: ProtectedRouteProps) {
  const { user } = useAuth();
  const { canAccess } = useSettings();

  if (!user) return <Navigate to="/login" replace />;

  if (!canAccess(module)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
