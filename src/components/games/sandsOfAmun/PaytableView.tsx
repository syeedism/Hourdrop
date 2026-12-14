import React from 'react';
import { PAYLINES, SYMBOL_ORDER, SYMBOLS } from './symbols';
import { SymbolTile } from './SymbolTile';

interface PaytableViewProps {
  currentBet: number;
  currency: string;
  houseEdge?: number;
  mode: 'paytable' | 'rules';
}

function formatUsdtVal(n: number): string {
  const num = Number(n) || 0;
  if (Math.abs(num - Number(num.toFixed(2))) < 0.0001) {
    return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

export const PaytableView: React.FC<PaytableViewProps> = ({
  currentBet,
  currency,
  houseEdge = 1,
  mode,
}) => {
  const lineBet = currentBet / PAYLINES.length;
  const edge = Math.min(25, Math.max(0.1, Number(houseEdge) || 1));
  const slotScale = (100 - edge) / 100 / 0.99;

  return (
    <div className="max-w-5xl mx-auto space-y-10">
      {mode === 'paytable' ? (
        <>
          <section>
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#2E2418] pb-4">
              <div>
                <h2 className="font-egyptian text-2xl sm:text-3xl font-bold text-[#FCE394]">
                  Royal Paytable
                </h2>
                <p className="text-sm text-[#B8A994] mt-1">
                  Payouts dynamically scaled to your current wager of{' '}
                  <span className="font-mono tabular-nums text-[#F5D061] font-semibold">
                    {formatUsdtVal(currentBet)} {currency}
                  </span>{' '}
                  across 5 active paylines.
                </p>
              </div>
              <div className="text-xs text-[#9C8D77]">
                Line Stake:{' '}
                <span className="font-mono tabular-nums text-[#E4D5BF]">
                  {formatUsdtVal(lineBet)} {currency}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-6">
              {SYMBOL_ORDER.map((id) => {
                const sym = SYMBOLS[id];
                const rawPayout =
                  sym.role === 'scatter'
                    ? currentBet * sym.payout3 * slotScale
                    : lineBet * sym.payout3 * slotScale;
                const payoutVal = Number(rawPayout.toFixed(4));

                return (
                  <div
                    key={id}
                    className="flex items-start gap-4 rounded-xl border border-[#322719] bg-[#15110D]/95 p-4"
                  >
                    <div className="w-20 shrink-0">
                      <SymbolTile symbolId={id} compact />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-egyptian text-base font-bold text-[#F5E2B0]">
                          {sym.name}
                        </h3>
                        <span className="font-mono tabular-nums text-sm font-bold text-[#FFE184] whitespace-nowrap">
                          {formatUsdtVal(payoutVal)} {currency}
                        </span>
                      </div>
                      <div className="text-xs text-[#9E8E76] mt-0.5">
                        {sym.role === 'scatter'
                          ? `3 Anywhere · ${sym.payout3}× Total Bet + 8 Free Spins`
                          : `3 of a Kind · ${sym.payout3}× Line Bet`}
                      </div>
                      <p className="text-xs text-[#C7B8A1] leading-relaxed mt-2">
                        {sym.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="pt-2">
            <h3 className="font-egyptian text-xl font-bold text-[#FCE394] border-b border-[#2E2418] pb-3">
              5 Classic 3×3 Paylines
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 mt-5">
              {PAYLINES.map((line) => {
                const activeSet = new Set(line.coords.map((c) => `${c.col}-${c.row}`));
                return (
                  <div
                    key={line.id}
                    className="rounded-xl border border-[#322719] bg-[#14100C] p-3.5 text-center"
                  >
                    <div className="text-xs font-semibold text-[#E8D8C0] mb-2.5">
                      {line.id}. {line.name}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 max-w-[96px] mx-auto">
                      {[0, 1, 2].map((row) =>
                        [0, 1, 2].map((col) => {
                          const isLit = activeSet.has(`${col}-${row}`);
                          return (
                            <span
                              key={`${col}-${row}`}
                              className="aspect-square rounded-[3px] border"
                              style={{
                                backgroundColor: isLit ? line.color : '#1C1712',
                                borderColor: isLit ? '#FFF2BE' : '#3A2E1F',
                              }}
                            />
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      ) : (
        <section className="space-y-8">
          <div className="border-b border-[#2E2418] pb-4">
            <h2 className="font-egyptian text-2xl sm:text-3xl font-bold text-[#FCE394]">
              Bonus Features & Sanctuary Rules
            </h2>
            <p className="text-sm text-[#B8A994] mt-1">
              Every special relic unlocks layered Egyptian mechanics backed by provably fair HMAC-SHA256 verification.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <article className="rounded-xl border border-[#352A1B] bg-[#15110D] p-5 space-y-2.5">
              <div className="text-xs font-medium text-[#F5C84C]">01. Wild Substitution</div>
              <h3 className="font-egyptian text-lg font-bold text-[#F8E7BA]">
                Pharaoh Mask Wilds (2×)
              </h3>
              <p className="text-sm text-[#C7B8A2] leading-relaxed">
                The Pharaoh Mask substitutes for any standard relic to complete winning paylines and automatically doubles (2×) the line payout. During Free Spins, any Pharaoh Mask that lands expands vertically to turn its entire column into Golden Wilds.
              </p>
            </article>

            <article className="rounded-xl border border-[#352A1B] bg-[#15110D] p-5 space-y-2.5">
              <div className="text-xs font-medium text-[#5BF0E2]">02. Scatter & Free Spins</div>
              <h3 className="font-egyptian text-lg font-bold text-[#F8E7BA]">
                Winged Scarab Free Spins
              </h3>
              <p className="text-sm text-[#C7B8A2] leading-relaxed">
                Two Scarabs anywhere award an instant 1.5× scatter blessing. Three Scarabs award 5× your total bet and launch 8 Free Spins starting at a 2× win multiplier—escalating up to 5× with every winning free spin.
              </p>
            </article>

            <article className="rounded-xl border border-[#352A1B] bg-[#15110D] p-5 space-y-2.5">
              <div className="text-xs font-medium text-[#5BF0E2]">03. Interactive Vault Minigame</div>
              <h3 className="font-egyptian text-lg font-bold text-[#F8E7BA]">
                Chamber of Canopic Jars
              </h3>
              <p className="text-sm text-[#C7B8A2] leading-relaxed">
                Every Scarab that lands charges the 6-gem Scarab Vault meter above the reels. Filling all 6 gems opens the Chamber of Canopic Jars, where you unseal alabaster jars for gold hoards, vault multipliers, extra Free Spins, or the 2× Scarab Key.
              </p>
            </article>

            <article className="rounded-xl border border-[#352A1B] bg-[#15110D] p-5 space-y-2.5">
              <div className="text-xs font-medium text-[#F5C84C]">04. Progressive Pillars</div>
              <h3 className="font-egyptian text-lg font-bold text-[#F8E7BA]">
                Expanding Anubis Jackpots & Wheel of Ra
              </h3>
              <p className="text-sm text-[#C7B8A2] leading-relaxed">
                Every paid spin feeds four progressive pools: Mini, Minor, Major, and Grand. When Golden Anubis lands on 2 reels, molten obelisk pillars expand across those columns for an instant Mini or Minor Jackpot. Landing Anubis on all 3 reels expands the entire temple grid and opens the Wheel of Ra for Major and Grand prizes.
              </p>
            </article>
          </div>
        </section>
      )}
    </div>
  );
};
