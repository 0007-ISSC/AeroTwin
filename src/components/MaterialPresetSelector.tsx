import React from 'react';
import { MATERIAL_PRESETS } from '../math/heatSolvers';

interface MaterialPresetSelectorProps {
  alpha: number;
  onSelect: (alpha: number) => void;
}

export const MaterialPresetSelector: React.FC<MaterialPresetSelectorProps> = ({
  alpha,
  onSelect,
}) => {
  const activePreset = MATERIAL_PRESETS.find((m) => Math.abs(m.alpha - alpha) < 0.0006) ?? null;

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
