import { Component, type ReactNode } from "react";
import { RefreshCw, ArrowLeft } from "lucide-react";

// Keep the workspace navigation usable if an editor fails during rendering.
// Recovery is explicit. Never clear a draft or retry a write here.
export class RoomBoundary extends Component<{
  children: ReactNode;
  back: () => void;
}, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="co-empty" role="alert">
        <h2>Não foi possível exibir este conteúdo</h2>
        <p>Recarregue para tentar de novo. Alterações recentes podem estar pendentes de sincronização.</p>
        <button onClick={() => window.location.reload()}><RefreshCw size={16} />Recarregar</button>
        <button onClick={this.props.back}><ArrowLeft size={16} />Voltar à lista</button>
      </div>
    );
  }
}
