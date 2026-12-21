import React from 'react';
import { ChevronDown } from 'lucide-react';
import { MATERIAL_PRESETS } from '../math/heatSolvers';

interface MaterialPresetSelectorProps {
  alpha: number;
  onSelect: (alpha: number) => void;
  variant?: 'buttons' | 'dropdown';
  id?: string;
}

export const MaterialPresetSelector: React.FC<MaterialPresetSelectorProps> = ({
  alpha,
  onSelect,
  variant = 'buttons',
  id = 'material-preset-select',
}) => {
  const activePreset = MATERIAL_PRESETS.find((m) => Math.abs(m.alpha - alpha) < 0.0006) ?? null;

  if (variant === 'dropdown') {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={id} className="text-xs font-medium text-slate-700">
            Material Quick-Preset
          </label>
          <span className="text-[11px] font-mono text-slate-500 truncate">
            {activePreset ? activePreset.realAlphaLabel : 'Custom α'}
          </span>
        </div>
        <div className="relative">
          <select
            id={id}
            value={activePreset ? activePreset.id : 'custom'}
            onChange={(e) => {
              const chosen = MATERIAL_PRESETS.find((m) => m.id === e.target.value);
              if (chosen) onSelect(chosen.alpha);
            }}
            className="w-full appearance-none rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 focus:bg-white pl-3 pr-9 py-2 text-xs font-medium text-slate-900 transition-colors cursor-pointer"
          >
            {!activePreset && (
              <option value="custom" className="bg-white dark:bg-[#111a2e]">
                Custom diffusivity (α = {alpha.toFixed(3)})
              </option>
            )}
            <optgroup label="Common Academic Materials" className="bg-white dark:bg-[#111a2e]">
              {MATERIAL_PRESETS.filter((m) => ['copper', 'aluminum', 'iron', 'steel'].includes(m.id)).map(
                (preset) => (
                  <option key={preset.id} value={preset.id} className="bg-white dark:bg-[#111a2e]">
                    {preset.name} — α = {preset.alpha.toFixed(3)} ({preset.realAlphaLabel})
                  </option>
                ),
              )}
            </optgroup>
            <optgroup label="Benchmark Reference" className="bg-white dark:bg-[#111a2e]">
              {MATERIAL_PRESETS.filter((m) => m.id === 'benchmark').map((preset) => (
                <option key={preset.id} value={preset.id} className="bg-white dark:bg-[#111a2e]">
                  {preset.name} — α = {preset.alpha.toFixed(3)} ({preset.realAlphaLabel})
                </option>
              ))}
            </optgroup>
          </select>
          <ChevronDown
            className="w-3.5 h-3.5 text-slate-500 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
        </div>
        {activePreset && (
          <p className="text-[11px] text-slate-500 leading-snug">{activePreset.note}</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600">Material Preset</span>
        <span className="text-[11px] font-mono text-slate-500">
          {activePreset ? `${activePreset.name} · ${activePreset.realAlphaLabel}` : 'Custom α'}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {MATERIAL_PRESETS.map((preset) => {
          const isActive = activePreset?.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelect(preset.alpha)}
              title={`${preset.name} (${preset.realAlphaLabel}) — ${preset.note}`}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {preset.name}
              <span className="ml-1.5 font-mono-tabular text-[11px] opacity-75">
                {preset.alpha.toFixed(3)}
              </span>
            </button>
          );
        })}
      </div>
      {activePreset && (
        <p className="text-[11px] text-slate-500 leading-snug">{activePreset.note}</p>
      )}
    </div>
  );
};
