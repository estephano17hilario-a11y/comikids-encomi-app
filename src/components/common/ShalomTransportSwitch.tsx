import React from 'react';
import { Truck, Plane, Lock } from 'lucide-react';

export type ShalomModalidad = 'terrestre' | 'aereo';

interface ShalomTransportSwitchProps {
  value: ShalomModalidad;
  onChange: (next: ShalomModalidad) => void;
  compact?: boolean;
  label?: string;
  helperText?: boolean;
  className?: string;
  /** Cuando es true (ej. aún no se elige agencia), el selector queda bloqueado */
  disabled?: boolean;
  /** Nota breve mostrada cuando está bloqueado por falta de agencia */
  disabledReason?: string;
  /** Si es false, la agencia solo admite terrestre: bloquea el cambio a aéreo y muestra una notita */
  aereoAllowed?: boolean;
  /** Texto de la notita cuando la agencia solo admite terrestre */
  terrestreOnlyNote?: string;
}

/**
 * Switch reutilizable Terrestre (predeterminado) <-> Aéreo para Agencia Shalom.
 */
export const ShalomTransportSwitch: React.FC<ShalomTransportSwitchProps> = ({
  value,
  onChange,
  compact = false,
  label = 'Modalidad de envío Shalom',
  helperText = true,
  className = '',
  disabled = false,
  disabledReason = 'Primero selecciona una agencia Shalom para habilitar esta opción.',
  aereoAllowed = true,
  terrestreOnlyNote = 'Esta agencia solo admite envío terrestre.',
}) => {
  const isTerrestreLocked = !disabled && aereoAllowed === false;
  const isLocked = disabled || isTerrestreLocked;
  const isAereo = !isLocked && value === 'aereo';

  const handleSelect = (next: ShalomModalidad) => {
    if (disabled) return;
    if (next === 'aereo' && !aereoAllowed) return;
    onChange(next);
  };

  const handleToggle = () => {
    if (isLocked) return;
    onChange(isAereo ? 'terrestre' : 'aereo');
  };

  if (compact) {
    return (
      <div className={`inline-flex items-center gap-1.5 ${isLocked ? 'opacity-70' : ''} ${className}`}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => handleSelect('terrestre')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
            disabled ? 'cursor-not-allowed' : 'cursor-pointer'
          } ${
            !isAereo
              ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50 shadow-xs'
              : 'bg-slate-900/70 text-slate-400 border border-slate-700/60 hover:text-slate-200'
          }`}
          title="Envío Terrestre (Predeterminado)"
        >
          <Truck className="w-3 h-3 shrink-0" />
          <span>Terrestre</span>
          {isTerrestreLocked && <Lock className="w-2.5 h-2.5 shrink-0 text-emerald-300/80" />}
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={isAereo}
          aria-disabled={isLocked}
          disabled={isLocked}
          aria-label="Cambiar entre envío Terrestre y Aéreo"
          onClick={handleToggle}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
            isLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
          } ${
            isAereo
              ? 'bg-sky-500 border-sky-400'
              : 'bg-emerald-600/80 border-emerald-400/60'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
              isAereo ? 'translate-x-4.5' : 'translate-x-0.5'
            }`}
          />
        </button>

        <button
          type="button"
          disabled={isLocked}
          onClick={() => handleSelect('aereo')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
            isLocked
              ? 'bg-slate-900/50 text-slate-500 border border-slate-800 cursor-not-allowed opacity-55'
              : isAereo
              ? 'bg-sky-500/25 text-sky-200 border border-sky-400/60 shadow-xs cursor-pointer'
              : 'bg-slate-900/70 text-slate-400 border border-slate-700/60 hover:text-slate-200 cursor-pointer'
          }`}
          title={isTerrestreLocked ? terrestreOnlyNote : 'Envío Aéreo (Vía avión)'}
        >
          <Plane className="w-3 h-3 shrink-0" />
          <span>Aéreo</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border p-3 transition-all ${
        disabled
          ? 'bg-white/[0.03] border-white/10 opacity-75'
          : isAereo
          ? 'bg-sky-500/10 border-sky-400/45 shadow-md shadow-sky-950/20'
          : 'bg-white/5 border-white/12'
      } ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
              disabled
                ? 'bg-slate-800/70 border-white/10 text-slate-400'
                : isAereo
                ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
            }`}
          >
            {disabled ? (
              <Lock className="w-4 h-4" />
            ) : isAereo ? (
              <Plane className="w-4.5 h-4.5" />
            ) : (
              <Truck className="w-4.5 h-4.5" />
            )}
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 leading-tight">
              {label}
            </span>
            <span
              className={`block text-xs font-black leading-tight mt-0.5 ${
                disabled
                  ? 'text-slate-400'
                  : isAereo
                  ? 'text-sky-200'
                  : 'text-emerald-200'
              }`}
            >
              {disabled
                ? 'Elige tu agencia primero'
                : isTerrestreLocked
                ? '🚚 Envío Terrestre (Única modalidad)'
                : isAereo
                ? '✈️ Envío Aéreo activado'
                : '🚚 Envío Terrestre (Predeterminado)'}
            </span>
          </div>
        </div>

        {/* Control Switch Terrestre <-> Aéreo */}
        <div
          className={`flex items-center justify-between sm:justify-end gap-2 bg-slate-950/70 px-2.5 py-1.5 rounded-xl border border-white/10 shrink-0 ${
            disabled ? 'opacity-55 pointer-events-none select-none' : ''
          }`}
        >
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleSelect('terrestre')}
            className={`inline-flex items-center gap-1 text-[11px] font-bold transition-colors ${
              disabled ? 'cursor-not-allowed text-slate-400' : isTerrestreLocked ? 'cursor-default text-emerald-300' : !isAereo ? 'text-emerald-300 cursor-pointer' : 'text-slate-400 hover:text-slate-200 cursor-pointer'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span>Terrestre</span>
            {isTerrestreLocked && <Lock className="w-3 h-3 text-emerald-300/80" />}
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={isAereo}
            aria-disabled={isLocked}
            disabled={isLocked}
            aria-label="Seleccionar envío Terrestre o Aéreo en Shalom"
            onClick={handleToggle}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400/40 ${
              isLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
            } ${
              isAereo
                ? 'bg-sky-500 border-sky-300/70'
                : 'bg-emerald-600/80 border-emerald-400/60'
            }`}
          >
            <span
              className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-md transition-transform ${
                isAereo ? 'translate-x-5.5' : 'translate-x-0.5'
              }`}
            />
          </button>

          <button
            type="button"
            disabled={isLocked}
            onClick={() => handleSelect('aereo')}
            className={`inline-flex items-center gap-1 text-[11px] font-bold transition-colors ${
              isLocked
                ? 'text-slate-500 cursor-not-allowed opacity-50'
                : isAereo
                ? 'text-sky-300 cursor-pointer'
                : 'text-slate-400 hover:text-slate-200 cursor-pointer'
            }`}
            title={isTerrestreLocked ? terrestreOnlyNote : 'Envío Aéreo'}
          >
            <Plane className="w-3.5 h-3.5" />
            <span>Aéreo</span>
          </button>
        </div>
      </div>

      {disabled && disabledReason && (
        <p className="mt-2 pt-2 border-t border-white/8 text-[11px] text-slate-400 leading-snug flex items-center gap-1.5">
          <Lock className="w-3 h-3 shrink-0 text-slate-500" />
          <span>{disabledReason}</span>
        </p>
      )}

      {isTerrestreLocked && (
        <p className="mt-2 pt-2 border-t border-emerald-400/15 text-[11px] text-slate-300/90 leading-snug flex items-center gap-1.5">
          <Lock className="w-3 h-3 shrink-0 text-emerald-400/80" />
          <span>{terrestreOnlyNote}</span>
        </p>
      )}

      {!isLocked && helperText && isAereo && (
        <p className="mt-2 pt-2 border-t border-sky-400/20 text-[11px] text-sky-200/90 leading-snug">
          ✈️ Se despachará por <strong>vía aérea</strong> hacia la agencia Shalom seleccionada (tarifa aérea según destino).
        </p>
      )}
    </div>
  );
};
