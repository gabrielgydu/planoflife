import { useGoBack } from '../../hooks/useBackNavigation'
import { IntencoesScreen } from './IntencoesScreen'

/** The intentions list as a page of the Devocionário (`/devocionario/intencoes`). */
export function IntencoesView() {
  const goBack = useGoBack('/devocionario')
  return (
    <div className="min-h-full">
      <IntencoesScreen onBack={goBack} />
    </div>
  )
}
