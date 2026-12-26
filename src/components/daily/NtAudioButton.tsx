import { useSyncExternalStore } from 'react'
import { Headphones, Loader2, Pause, Play, X } from 'lucide-react'
import { ntAudioPlayer } from '../../utils/ntAudio/player'

interface NtAudioButtonProps {
  /** Start, pause or go on. Runs inside the tap: the iPhone allows sound nowhere else. */
  onToggle: () => void
}

function formatClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * The pill that reads the New Testament aloud. It reads the player's store itself, so the
 * once-a-second countdown re-renders only this pill and never the text around it.
 */
export function NtAudioButton({ onToggle }: NtAudioButtonProps) {
  const { status, secondsLeft } = useSyncExternalStore(ntAudioPlayer.subscribe, ntAudioPlayer.getState)
  const clock = formatClock(secondsLeft)
  const playing = status === 'playing'

  const label = {
    idle: 'Ouvir a leitura a partir deste versículo',
    loading: 'Carregando o áudio. Toque para pausar',
    playing: `Pausar áudio (${clock} restantes)`,
    paused: `Continuar áudio (${clock} restantes)`,
    error: 'Sem áudio. Toque para tentar de novo',
  }[status]

  return (
    <div className="flex rounded-full overflow-hidden shadow-lg bg-surface-secondary dark:bg-surface-secondary-dark">
      <button
        onClick={onToggle}
        aria-label={label}
        className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium tabular-nums transition-colors ${
          playing
            ? 'bg-primary text-white dark:bg-primary-light dark:text-surface-dark'
            : 'text-text-secondary dark:text-text-secondary-dark hover:bg-border/50 dark:hover:bg-border-dark/50'
        }`}
      >
        {status === 'loading' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : playing ? (
          <Pause className="w-3.5 h-3.5" fill="currentColor" />
        ) : status === 'paused' ? (
          <Play className="w-3.5 h-3.5" fill="currentColor" />
        ) : (
          <Headphones className="w-3.5 h-3.5" />
        )}
        {/* The word stays while paused: play and a time alone are the timer's look too, and
            its pill sits right below. */}
        {(status === 'idle' || status === 'paused') && <span>Ouvir</span>}
        {status === 'error' && 'Sem áudio'}
        {/* While loading the time only shows once it is known, so the pill of a tap that
            is still being planned is the spinner alone. */}
        {(playing || ((status === 'loading' || status === 'paused') && secondsLeft > 0)) && clock}
      </button>
      {status === 'paused' && (
        <button
          onClick={ntAudioPlayer.stop}
          aria-label="Encerrar áudio"
          className="px-2.5 py-2 border-l border-border/60 dark:border-border-dark/60 text-text-muted dark:text-text-muted-dark hover:bg-border/50 dark:hover:bg-border-dark/50 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  )
}
