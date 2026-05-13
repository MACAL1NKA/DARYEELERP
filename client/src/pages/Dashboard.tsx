import {
  Bell,
  CalendarDays,
  MessageSquare,
  ShieldCheck,
  MapPin,
} from "lucide-react";
import { useSettings } from "../SettingsContext";

export default function Dashboard() {
  const { settings } = useSettings();

  return (
    <div className="p-8 pb-24 bg-slate-50 min-h-screen">
      <header className="mb-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-500">
              Business Profile
            </p>
            <h1 className="text-4xl font-extrabold text-slate-900">
              {settings.company_name || "Business Name"}
            </h1>
            <p className="mt-2 text-sm text-slate-600 flex items-center gap-2">
              <MapPin size={16} className="text-slate-400" />
              {settings.company_address || "Business location"}
            </p>
            {settings.company_tagline && (
              <p className="mt-3 text-sm text-slate-500 max-w-2xl">
                {settings.company_tagline}
              </p>
            )}
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm max-w-sm">
            <p className="text-xs uppercase tracking-[0.3em] text-slate-400">
              Theme of the Week
            </p>
            <p className="mt-3 text-xl font-semibold text-slate-900">
              {settings.theme_of_the_week || "No theme set yet"}
            </p>
          </div>
        </div>
      </header>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-500">
                Message from Manager
              </p>
            </div>
            <MessageSquare className="text-blue-600" size={22} />
          </div>
          <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-700 min-h-30">
            {settings.manager_message ||
              "No manager message available. Please ask a manager to update this in Settings."}
          </p>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-500">
                Important Notice
              </p>
            </div>
            <Bell className="text-amber-600" size={22} />
          </div>
          <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-700 min-h-30">
            {settings.important_notice ||
              "No notices available yet. Managers can add important notices in Settings."}
          </p>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-500">
                Rules & Regulations
              </p>
            </div>
            <ShieldCheck className="text-emerald-600" size={22} />
          </div>
          <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-700 min-h-30">
            {settings.rules_and_regulations ||
              "No rules defined yet. Managers can update rules in Settings."}
          </p>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-500">
                Contact Info
              </p>
            </div>
            <CalendarDays className="text-violet-600" size={22} />
          </div>
          <div className="mt-5 space-y-3 text-sm text-slate-700">
            <div>
              <p className="text-xs uppercase tracking-[0.25em] text-slate-400">
                Phone
              </p>
              <p className="mt-1 font-medium">
                {settings.company_phone || "Not set"}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.25em] text-slate-400">
                Email
              </p>
              <p className="mt-1 font-medium">
                {settings.company_email || "Not set"}
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
