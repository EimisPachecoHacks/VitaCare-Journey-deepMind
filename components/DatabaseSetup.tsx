
import React, { useState } from 'react';
import { X, Copy, Database, Check, Server, HardDrive } from 'lucide-react';

interface DatabaseSetupProps {
  isOpen: boolean;
  onClose: () => void;
}

const SQL_SCRIPT = `-- 1. Create the 'cases' table
create table if not exists cases (
  id uuid default gen_random_uuid() primary key,
  pin text unique not null,
  patient_id text not null,
  procedure_type text not null,
  patient_data jsonb not null,
  simulation_data jsonb not null,
  portrait_data jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2. Unique index on patient_id + procedure_type for upsert by patient
create unique index if not exists idx_cases_patient_procedure
  on cases (patient_id, procedure_type);

-- 3. Enable Row Level Security (RLS)
alter table cases enable row level security;

-- 4. Create policies for 'cases' (Drop first to avoid conflicts if re-running)
drop policy if exists "Allow public inserts" on cases;
create policy "Allow public inserts" on cases for insert to anon, authenticated with check (true);

drop policy if exists "Allow public updates" on cases;
create policy "Allow public updates" on cases for update to anon, authenticated using (true) with check (true);

drop policy if exists "Allow public access via PIN" on cases;
create policy "Allow public access via PIN" on cases for select to anon, authenticated using (true);

drop policy if exists "Allow public deletes" on cases;
create policy "Allow public deletes" on cases for delete to anon, authenticated using (true);

-- 5. Create Storage Bucket 'vitacare-vault'
insert into storage.buckets (id, name, public)
values ('vitacare-vault', 'vitacare-vault', true)
on conflict (id) do nothing;

-- 6. Storage Policies (Allow public read/write for demo — anon + authenticated)
drop policy if exists "Public Access" on storage.objects;
create policy "Public Access" on storage.objects for select to anon, authenticated using ( bucket_id = 'vitacare-vault' );

drop policy if exists "Public Upload" on storage.objects;
create policy "Public Upload" on storage.objects for insert to anon, authenticated with check ( bucket_id = 'vitacare-vault' );

drop policy if exists "Public Overwrite" on storage.objects;
create policy "Public Overwrite" on storage.objects for update to anon, authenticated using ( bucket_id = 'vitacare-vault' );

drop policy if exists "Public Delete" on storage.objects;
create policy "Public Delete" on storage.objects for delete to anon, authenticated using ( bucket_id = 'vitacare-vault' );

-- 7. Create the 'audit_logs' table (monitoring & audit trail)
create table if not exists audit_logs (
  id uuid default gen_random_uuid() primary key,
  event_type text not null,
  actor_email text,
  actor_name text,
  patient_pin text,
  patient_id text,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

-- 8. Enable RLS on audit_logs
alter table audit_logs enable row level security;

-- 9. Policies for audit_logs (append-only from frontend — no update/delete)
drop policy if exists "Allow public audit inserts" on audit_logs;
create policy "Allow public audit inserts" on audit_logs for insert to anon, authenticated with check (true);

drop policy if exists "Allow public audit reads" on audit_logs;
create policy "Allow public audit reads" on audit_logs for select to anon, authenticated using (true);
`;

const DatabaseSetup: React.FC<DatabaseSetupProps> = ({ isOpen, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(SQL_SCRIPT);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-3xl bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-slate-900 text-white p-6 flex justify-between items-center shrink-0">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-blue-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-900/50">
              <Database size={24} />
            </div>
            <div>
              <h2 className="text-xl font-bold">Supabase Initialization</h2>
              <p className="text-slate-400 text-xs uppercase tracking-wider font-bold">Required Backend Setup</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="w-10 h-10 bg-white/10 hover:bg-white/20 rounded-full flex items-center justify-center transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="p-8 overflow-y-auto custom-scrollbar">
          <div className="space-y-8">
            {/* Step 1: SQL */}
            <section>
              <div className="flex items-center gap-3 mb-4">
                <Server className="text-blue-600" size={20} />
                <h3 className="font-bold text-slate-800">1. Run SQL Script</h3>
              </div>
              <p className="text-sm text-slate-500 mb-4 leading-relaxed">
                Copy the script below and run it in your Supabase Project's <strong>SQL Editor</strong>. This will automatically create the database tables, security policies, and storage buckets required for the app.
              </p>
              
              <div className="relative group">
                <div className="absolute right-4 top-4">
                  <button 
                    onClick={handleCopy}
                    className="flex items-center gap-2 px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg backdrop-blur-md transition-all text-xs font-bold uppercase tracking-wider border border-white/10"
                  >
                    {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
                    {copied ? 'Copied' : 'Copy SQL'}
                  </button>
                </div>
                <pre className="bg-slate-900 text-slate-300 p-6 rounded-2xl text-sm font-mono overflow-x-auto border border-slate-800 leading-relaxed shadow-inner">
                  {SQL_SCRIPT}
                </pre>
              </div>
            </section>

            {/* Step 2: Confirmation */}
            <section className="bg-emerald-50/50 p-6 rounded-2xl border border-emerald-100">
               <div className="flex items-center gap-3 mb-3">
                <HardDrive className="text-emerald-600" size={20} />
                <h3 className="font-bold text-slate-800">2. Configuration Complete</h3>
              </div>
              <p className="text-sm text-emerald-800">
                Once the script runs successfully (returns "Success" or no errors), your app is fully connected. You can close this window and start uploading cases.
              </p>
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="p-6 border-t border-slate-100 bg-slate-50 flex justify-end">
          <button 
            onClick={onClose}
            className="px-8 py-3 bg-blue-700 text-white rounded-xl font-bold hover:bg-blue-800 transition-all shadow-lg"
          >
            Close & Start App
          </button>
        </div>
      </div>
    </div>
  );
};

export default DatabaseSetup;
