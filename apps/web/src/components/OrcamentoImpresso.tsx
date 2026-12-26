import { createPortal } from 'react-dom'
import { formatBRL, formatDate, formatPhone } from '@/lib/format'
import { AVISO, textoPagamento, type Orcamento } from '@/lib/simulacao'

/** Folha do cliente. Fica escondida na tela e é a única coisa que sai na impressão (ver index.css). */
export function OrcamentoImpresso({ orcamento: o, cliente, telefone, vendedor, loja }: {
  orcamento: Orcamento; cliente: string; telefone: string | null; vendedor: string; loja?: { name: string; address: string | null; city: string | null }
}) {
  const local = [loja?.address, loja?.city && !loja.address?.includes(loja.city) ? loja.city : null].filter(Boolean).join(' · ')
  return createPortal(
    <div className="fc-impressao">
      <header>
        <img src="/flashop-logo.png" alt="Flashop" />
        <div><strong>{loja?.name}</strong>{local && <p>{local}</p>}</div>
      </header>
      <h1>Simulação de compra</h1>
      <p>{formatDate(new Date())}{cliente.trim() && <> · Cliente: <strong>{cliente.trim()}</strong></>}{telefone && ` · ${formatPhone(telefone)}`}</p>
      <table>
        <tbody>
          {o.itens.map((i, k) => <tr key={k}><td>{i.nome}</td><td>{formatBRL(i.valor)}</td></tr>)}
          {o.troca && (
            <tr>
              <td>{o.troca.nome} na troca{o.troca.avarias.length > 0 && <small>Avaliado com: {o.troca.avarias.join(', ')}</small>}</td>
              <td>− {formatBRL(o.troca.valor)}</td>
            </tr>
          )}
          {(o.troca || o.itens.length > 1) && <tr className="fc-soma"><td>Valor à vista</td><td>{formatBRL(o.aPagar)}</td></tr>}
        </tbody>
      </table>
      {o.pagamentos.length > 0 && <><h2>Pagamento</h2>{o.pagamentos.map((p, k) => <p key={k}>{textoPagamento(p)}</p>)}</>}
      <p className="fc-total"><span>{o.pagamentos.length ? 'Total a pagar' : 'Total à vista'}</span><span>{formatBRL(o.total)}</span></p>
      <footer><p>Atendimento: {vendedor}</p><p>{AVISO}</p></footer>
    </div>,
    document.body,
  )
}
