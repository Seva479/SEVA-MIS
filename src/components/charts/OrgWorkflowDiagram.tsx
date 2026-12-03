import React from 'react';
import { ArrowRight, CloudUpload, Database, FileSpreadsheet, Smartphone, Users } from 'lucide-react';

interface OrgWorkflowDiagramProps {
  orgName: string;
  projectCount: number;
  collectorCount: number;
  submissionCount: number;
  driveConnected: boolean;
}

/**
 * Clean visual data-pipeline & team workflow diagram illustrating how field data flows
 * from offline mobile collection to isolated PostgreSQL storage and per-tenant Google Drive.
 */
export const OrgWorkflowDiagram: React.FC<OrgWorkflowDiagramProps> = ({
  orgName,
  projectCount,
  collectorCount,
  submissionCount,
  driveConnected,
}) => {
  const nodes = [
    {
      icon: Smartphone,
      title: 'Field Collectors (PWA)',
      metric: `${collectorCount} active collectors`,
      sub: 'Offline IndexedDB + GPS & Photos',
      accent: 'text-slate-900 bg-slate-100',
    },
    {
      icon: Database,
      title: 'Tenant PostgreSQL',
      metric: `${submissionCount} isolated records`,
      sub: `${projectCount} projects under ${orgName}`,
      accent: 'text-teal-800 bg-teal-50',
    },
    {
      icon: FileSpreadsheet,
      title: 'Analytics & Reports',
      metric: 'Live KPIs + Excel/PDF',
      sub: 'Verification & scheduled briefs',
      accent: 'text-indigo-800 bg-indigo-50',
    },
    {
      icon: CloudUpload,
      title: 'NGO Google Drive',
      metric: driveConnected ? 'Connected & syncing' : 'Not yet connected',
      sub: `NGO MIS - ${orgName}`,
      accent: driveConnected ? 'text-emerald-800 bg-emerald-50' : 'text-amber-800 bg-amber-50',
    },
  ];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Data Collection & Backup Pipeline</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            End-to-end field-to-Drive isolation flow for {orgName}
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <Users className="h-3.5 w-3.5 text-teal-700" />
          <span className="tabular-nums">{collectorCount} field staff</span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
        {nodes.map((node, idx) => {
          const Icon = node.icon;
          return (
            <div key={node.title} className="relative flex items-stretch gap-2">
              <div className="flex-1 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
                <div className={`inline-flex h-8 w-8 items-center justify-center rounded-md ${node.accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <div className="mt-2.5 text-xs font-semibold text-slate-900">{node.title}</div>
                <div className="mt-1 text-xs font-medium text-teal-800 tabular-nums">{node.metric}</div>
                <div className="mt-0.5 text-[11px] text-slate-500 truncate" title={node.sub}>
                  {node.sub}
                </div>
              </div>
              {idx < nodes.length - 1 && (
                <div className="hidden md:flex items-center text-slate-300 shrink-0">
                  <ArrowRight className="h-4 w-4" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
