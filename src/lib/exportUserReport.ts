import { jsPDF } from 'jspdf';
import type { AdminUserDetailResponse, AdminUserRow } from '../types';

function sanitizeFilename(raw: string): string {
  return (raw || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'user';
}

function fmtUsd(n: number): string {
  return `$${Number(n || 0).toFixed(2)}`;
}

function fmtUsdt(n: number): string {
  return `${Number(n || 0).toFixed(4)} USDT`;
}

function fmtDate(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleString();
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1000);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient | CanvasPattern,
  stroke?: string
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

export async function downloadUserStatsImage(details: AdminUserDetailResponse): Promise<void> {
  const u = details.user;
  const txs = details.transactions.slice(0, 10);
  const bets = details.recentBets.slice(0, 10);

  const width = 1280;
  const txRowsHeight = Math.max(1, txs.length) * 32 + 54;
  const betRowsHeight = Math.max(1, bets.length) * 32 + 54;
  const height = 650 + txRowsHeight + betRowsHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Background
  ctx.fillStyle = '#0B0E14';
  ctx.fillRect(0, 0, width, height);

  // Header Banner
  const grad = ctx.createLinearGradient(0, 0, width, 120);
  grad.addColorStop(0, '#0F2A26');
  grad.addColorStop(0.55, '#131722');
  grad.addColorStop(1, '#261D10');
  drawRoundedRect(ctx, 32, 28, width - 64, 110, 16, grad, '#334155');

  ctx.fillStyle = '#34D399';
  ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('HOURDROP · ADMIN USER FULL STATISTICS REPORT', 56, 62);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(`@${u.username}  (${u.email})`, 56, 98);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    `ID: ${u.id}   ·   Generated: ${new Date().toLocaleString()}`,
    56,
    124
  );

  // 4 Primary KPI Cards
  const kpis = [
    { label: 'MAIN WALLET', value: fmtUsdt(u.balances.USDT || 0), color: '#34D399' },
    { label: 'RAIN WALLET', value: fmtUsdt(u.rainBalanceUsdt || 0), color: '#22D3EE' },
    { label: 'BONUS WALLET', value: fmtUsdt(u.bonusBalanceUsdt || 0), color: '#FBBF24' },
    {
      label: 'DEPOSITED / WITHDRAWN',
      value: `${fmtUsd(u.totalDepositedUsd || 0)} / ${fmtUsd(u.totalWithdrawnUsd || 0)}`,
      color: '#F8FAFC',
    },
  ];
  const cardW = (width - 64 - 48) / 4;
  kpis.forEach((k, idx) => {
    const cx = 32 + idx * (cardW + 16);
    drawRoundedRect(ctx, cx, 158, cardW, 96, 12, '#131722', '#1E293B');
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(k.label, cx + 18, 188);
    ctx.fillStyle = k.color;
    ctx.font = '700 21px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(k.value, cx + 18, 224);
  });

  // Two Detail Columns: Account/Security & Wager/Addresses
  const colW = (width - 64 - 20) / 2;
  drawRoundedRect(ctx, 32, 274, colW, 240, 14, '#131722', '#1E293B');
  drawRoundedRect(ctx, 32 + colW + 20, 274, colW, 240, 14, '#131722', '#1E293B');

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 16px system-ui, -apple-system, sans-serif';
  ctx.fillText('Account, Security & KYC Profile', 52, 306);
  ctx.fillText('Wager Telemetry & Deposit Addresses', 52 + colW + 20, 306);

  const leftRows: [string, string][] = [
    ['Auth Method', `${u.authMethod.toUpperCase()}${u.isAdmin ? ' (ADMIN)' : ''}`],
    ['Account Status', u.suspended ? `SUSPENDED (${u.suspensionReason || 'Admin'})` : 'Active'],
    ['2FA Protection', u.twoFactorEnabled ? 'Enabled' : 'Disabled'],
    [
      'KYC Status',
      `${u.kyc.status.toUpperCase()}${u.kyc.fullName ? ` · ${u.kyc.fullName}` : ''}`,
    ],
    ['Joined Date', fmtDate(u.createdAt)],
    ['Last Active', fmtDate(u.lastActiveAt)],
  ];
  leftRows.forEach(([label, val], i) => {
    const ry = 338 + i * 28;
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillText(label, 52, ry);
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(val.slice(0, 44), 190, ry);
  });

  const rightRows: [string, string][] = [
    ['Total Wagered', fmtUsd(u.wagerCompletedUsd || 0)],
    ['Recent Bet Net', fmtUsd(u.totalBetProfitUsd || 0)],
    ['Rain Wager Left', fmtUsd(u.rainWagerRemainingUsd || 0)],
    ['Bonus Wager Left', fmtUsd(u.bonusWagerRemainingUsd || 0)],
    ['ERC20 Addr', u.depositAddresses.ERC20 || '—'],
    ['BEP20 Addr', u.depositAddresses.BEP20 || '—'],
  ];
  rightRows.forEach(([label, val], i) => {
    const rx = 52 + colW + 20;
    const ry = 338 + i * 28;
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillText(label, rx, ry);
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(val.slice(0, 46), rx + 132, ry);
  });

  // Seed Box
  drawRoundedRect(ctx, 32, 530, width - 64, 52, 10, '#131722', '#1E293B');
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    `Provably Fair Seed: ${u.fairness?.clientSeed || '—'}   |   Nonce: #${u.fairness?.nonce ?? 0}   |   Server Hash: ${(u.fairness?.serverSeedHash || '—').slice(0, 44)}...`,
    52,
    561
  );

  // Recent Transactions Table
  let yCursor = 602;
  drawRoundedRect(ctx, 32, yCursor, width - 64, txRowsHeight, 14, '#131722', '#1E293B');
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Recent Transactions (Showing ${txs.length} of ${details.transactions.length})`, 52, yCursor + 32);

  if (txs.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillText('No wallet transactions recorded.', 52, yCursor + 66);
  } else {
    txs.forEach((tx, idx) => {
      const ty = yCursor + 64 + idx * 32;
      ctx.fillStyle = '#FBBF24';
      ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(tx.type.toUpperCase().slice(0, 14), 52, ty);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '400 12px system-ui, sans-serif';
      ctx.fillText((tx.details || '').slice(0, 74), 195, ty);

      ctx.fillStyle = tx.amount >= 0 ? '#34D399' : '#FB7185';
      ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`${tx.amount >= 0 ? '+' : ''}${tx.amount.toFixed(4)} USDT`, 880, ty);

      ctx.fillStyle = '#94A3B8';
      ctx.fillText(new Date(tx.createdAt).toLocaleString().slice(0, 22), 1045, ty);
    });
  }

  // Recent Bets Table
  yCursor += txRowsHeight + 22;
  drawRoundedRect(ctx, 32, yCursor, width - 64, betRowsHeight, 14, '#131722', '#1E293B');
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Recent Provably Fair Bets (Showing ${bets.length} of ${details.recentBets.length})`, 52, yCursor + 32);

  if (bets.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillText('No bets placed yet.', 52, yCursor + 66);
  } else {
    bets.forEach((b, idx) => {
      const by = yCursor + 64 + idx * 32;
      ctx.fillStyle = '#38BDF8';
      ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`${b.game.toUpperCase()} (${b.walletType || 'main'})`, 52, by);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '400 12px system-ui, sans-serif';
      ctx.fillText((b.summary || '').slice(0, 48), 220, by);

      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(
        `Wager ${b.betAmount.toFixed(4)} · ${b.multiplier.toFixed(2)}x -> ${b.payoutAmount.toFixed(4)} USDT`,
        630,
        by
      );

      ctx.fillStyle = '#94A3B8';
      ctx.fillText(new Date(b.createdAt).toLocaleString().slice(0, 22), 1045, by);
    });
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error('Failed to encode PNG image.'));
    }, 'image/png');
  });
  triggerBlobDownload(blob, `hourdrop-user-stats-${sanitizeFilename(u.username)}.png`);
}

export function downloadUserStatsPdf(details: AdminUserDetailResponse): void {
  const u = details.user;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 40;
  let y = 44;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 42) {
      doc.addPage();
      y = 44;
    }
  };

  // Header
  doc.setFillColor(15, 42, 38);
  doc.roundedRect(margin, y, pageW - margin * 2, 76, 8, 8, 'F');
  doc.setTextColor(52, 211, 153);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('HOURDROP · ADMIN USER FULL STATISTICS REPORT', margin + 16, y + 22);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(`@${u.username}  (${u.email})`, margin + 16, y + 44);

  doc.setTextColor(203, 213, 225);
  doc.setFont('courier', 'normal');
  doc.setFontSize(9);
  doc.text(`User ID: ${u.id}   |   Generated: ${new Date().toLocaleString()}`, margin + 16, y + 62);
  y += 96;

  // Wallets & Volume Summary
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Wallets, Wagering & Financial Totals', margin, y);
  y += 14;

  const summaryPairs: [string, string][] = [
    ['Main Wallet (USDT)', fmtUsdt(u.balances.USDT || 0)],
    ['Rain Wallet (USDT)', fmtUsdt(u.rainBalanceUsdt || 0)],
    ['Bonus Wallet (USDT)', fmtUsdt(u.bonusBalanceUsdt || 0)],
    ['Total Deposited (USD)', fmtUsd(u.totalDepositedUsd || 0)],
    ['Total Withdrawn (USD)', fmtUsd(u.totalWithdrawnUsd || 0)],
    ['Total Wagered (USD)', fmtUsd(u.wagerCompletedUsd || 0)],
    ['Recent Bet Net Profit', fmtUsd(u.totalBetProfitUsd || 0)],
    ['Rain Wager Remaining', fmtUsd(u.rainWagerRemainingUsd || 0)],
    ['Bonus Wager Remaining', fmtUsd(u.bonusWagerRemainingUsd || 0)],
  ];

  doc.setFont('courier', 'normal');
  doc.setFontSize(9.5);
  summaryPairs.forEach(([k, v], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const xPos = margin + col * 265;
    const yPos = y + 12 + row * 18;
    doc.setTextColor(71, 85, 105);
    doc.text(`${k}:`, xPos, yPos);
    doc.setTextColor(15, 23, 42);
    doc.setFont('courier', 'bold');
    doc.text(v, xPos + 145, yPos);
    doc.setFont('courier', 'normal');
  });
  y += Math.ceil(summaryPairs.length / 2) * 18 + 22;

  // Account, Security, KYC & Addresses
  ensureSpace(150);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Account Profile, Security, KYC & Deposit Addresses', margin, y);
  y += 18;

  const profileLines: [string, string][] = [
    ['Auth Method / Admin', `${u.authMethod.toUpperCase()} / ${u.isAdmin ? 'YES' : 'NO'}`],
    ['Status', u.suspended ? `Suspended (${u.suspensionReason || 'Admin'})` : 'Active'],
    ['2FA / KYC Status', `${u.twoFactorEnabled ? '2FA Enabled' : 'No 2FA'} / KYC ${u.kyc.status.toUpperCase()}`],
    ['KYC Name & Country', `${u.kyc.fullName || '—'} (${u.kyc.country || '—'})`],
    ['Joined / Last Active', `${fmtDate(u.createdAt)}  |  ${fmtDate(u.lastActiveAt)}`],
    ['ERC20 Deposit Addr', u.depositAddresses.ERC20 || '—'],
    ['BEP20 Deposit Addr', u.depositAddresses.BEP20 || '—'],
    [
      'Client Seed / Nonce',
      `${u.fairness?.clientSeed || '—'} (#${u.fairness?.nonce ?? 0})`,
    ],
  ];

  doc.setFontSize(9);
  profileLines.forEach(([label, val]) => {
    ensureSpace(18);
    doc.setFont('courier', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(`${label}:`, margin, y);
    doc.setFont('courier', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(val.slice(0, 72), margin + 140, y);
    y += 15;
  });
  y += 12;

  // Transactions
  ensureSpace(60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(`3. Transaction History (${details.transactions.length})`, margin, y);
  y += 16;

  if (details.transactions.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No transactions recorded.', margin, y);
    y += 18;
  } else {
    doc.setFont('courier', 'normal');
    doc.setFontSize(8.2);
    details.transactions.slice(0, 50).forEach((tx) => {
      ensureSpace(24);
      doc.setTextColor(15, 23, 42);
      const line = `${new Date(tx.createdAt).toLocaleDateString()} | ${tx.type.toUpperCase()} (${tx.walletType || 'main'}) | ${tx.amount >= 0 ? '+' : ''}${tx.amount.toFixed(4)} USDT | ${tx.status || 'approved'}`;
      doc.text(line, margin, y);
      y += 11;
      doc.setTextColor(71, 85, 105);
      doc.text(`  ${(tx.details || '').slice(0, 96)}`, margin, y);
      y += 13;
    });
  }
  y += 8;

  // Recent Bets
  ensureSpace(60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(`4. Provably Fair Bets (${details.recentBets.length})`, margin, y);
  y += 16;

  if (details.recentBets.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No bets placed yet.', margin, y);
  } else {
    doc.setFont('courier', 'normal');
    doc.setFontSize(8.2);
    details.recentBets.slice(0, 50).forEach((b) => {
      ensureSpace(22);
      doc.setTextColor(15, 23, 42);
      doc.text(
        `${new Date(b.createdAt).toLocaleString()} | ${b.game.toUpperCase()} (${b.walletType || 'main'}) | Wager ${b.betAmount.toFixed(4)} @ ${b.multiplier.toFixed(2)}x -> ${b.payoutAmount.toFixed(4)} USDT`,
        margin,
        y
      );
      y += 13;
    });
  }

  doc.save(`hourdrop-user-stats-${sanitizeFilename(u.username)}.pdf`);
}

export async function downloadAllUsersStatsImage(users: AdminUserRow[]): Promise<void> {
  const rows = users.slice(0, 60);
  const width = 1440;
  const rowH = 38;
  const height = Math.max(300, 175 + rows.length * rowH + 40);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = '#0B0E14';
  ctx.fillRect(0, 0, width, height);

  drawRoundedRect(ctx, 28, 24, width - 56, 86, 14, '#131722', '#334155');
  ctx.fillStyle = '#34D399';
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('HOURDROP · ALL REGISTERED USERS FULL STATISTICS', 50, 54);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText(
    `Total Users: ${users.length}   ·   Generated: ${new Date().toLocaleString()}`,
    50,
    88
  );

  // Table Header
  drawRoundedRect(ctx, 28, 126, width - 56, 36, 8, '#1A202E', '#334155');
  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('USERNAME / EMAIL', 44, 148);
  ctx.fillText('MAIN USDT', 410, 148);
  ctx.fillText('RAIN USDT', 540, 148);
  ctx.fillText('BONUS USDT', 670, 148);
  ctx.fillText('DEP / WDR ($)', 810, 148);
  ctx.fillText('WAGERED ($)', 980, 148);
  ctx.fillText('BETS / TXS', 1120, 148);
  ctx.fillText('KYC / 2FA / STATUS', 1245, 148);

  rows.forEach((u, idx) => {
    const ry = 174 + idx * rowH;
    drawRoundedRect(
      ctx,
      28,
      ry,
      width - 56,
      rowH - 4,
      6,
      idx % 2 === 0 ? '#111622' : '#0E131D'
    );
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText(`${u.username} (${u.email})`.slice(0, 40), 44, ry + 22);

    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#34D399';
    ctx.fillText((u.balances?.USDT || 0).toFixed(4), 410, ry + 22);

    ctx.fillStyle = '#22D3EE';
    ctx.fillText((u.rainBalanceUsdt || 0).toFixed(4), 540, ry + 22);

    ctx.fillStyle = '#FBBF24';
    ctx.fillText((u.bonusBalanceUsdt || 0).toFixed(4), 670, ry + 22);

    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(
      `${(u.totalDepositedUsd || 0).toFixed(2)} / ${(u.totalWithdrawnUsd || 0).toFixed(2)}`,
      810,
      ry + 22
    );
    ctx.fillText(`${(u.wagerCompletedUsd || 0).toFixed(2)}`, 980, ry + 22);
    ctx.fillText(`${u.totalBetsCount || 0} / ${u.totalTxCount || 0}`, 1120, ry + 22);

    ctx.fillStyle = u.suspended ? '#FB7185' : '#94A3B8';
    ctx.fillText(
      `${u.kycStatus.toUpperCase()} · ${u.twoFactorEnabled ? '2FA' : 'NO2FA'}${u.suspended ? ' · SUSP' : ''}`,
      1245,
      ry + 22
    );
  });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error('Failed to encode PNG image.'));
    }, 'image/png');
  });
  triggerBlobDownload(blob, `hourdrop-all-users-stats-${Date.now()}.png`);
}

export function downloadAllUsersStatsPdf(users: AdminUserRow[]): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 32;
  let y = 36;

  const drawHeader = () => {
    doc.setFillColor(15, 42, 38);
    doc.roundedRect(margin, y, pageW - margin * 2, 48, 6, 6, 'F');
    doc.setTextColor(52, 211, 153);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('HOURDROP · ALL USERS STATISTICS FULL DETAIL', margin + 14, y + 18);
    doc.setTextColor(255, 255, 255);
    doc.setFont('courier', 'normal');
    doc.setFontSize(9);
    doc.text(
      `Total Registered Users: ${users.length}   |   Generated: ${new Date().toLocaleString()}`,
      margin + 14,
      y + 36
    );
    y += 64;

    doc.setFillColor(30, 41, 59);
    doc.rect(margin, y, pageW - margin * 2, 20, 'F');
    doc.setTextColor(226, 232, 240);
    doc.setFont('courier', 'bold');
    doc.setFontSize(8.2);
    doc.text('PLAYER / EMAIL', margin + 8, y + 13);
    doc.text('MAIN USDT', margin + 235, y + 13);
    doc.text('RAIN USDT', margin + 315, y + 13);
    doc.text('BONUS USDT', margin + 395, y + 13);
    doc.text('DEP / WDR ($)', margin + 475, y + 13);
    doc.text('WAGERED ($)', margin + 575, y + 13);
    doc.text('BETS/TX', margin + 655, y + 13);
    doc.text('KYC / 2FA / STATUS', margin + 715, y + 13);
    y += 28;
  };

  drawHeader();

  doc.setFont('courier', 'normal');
  doc.setFontSize(8);

  users.forEach((u, idx) => {
    if (y > pageH - 42) {
      doc.addPage();
      y = 36;
      drawHeader();
    }
    if (idx % 2 === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y - 10, pageW - margin * 2, 18, 'F');
    }
    doc.setTextColor(15, 23, 42);
    doc.text(`${u.username} (${u.email})`.slice(0, 36), margin + 8, y);
    doc.text((u.balances?.USDT || 0).toFixed(4), margin + 235, y);
    doc.text((u.rainBalanceUsdt || 0).toFixed(4), margin + 315, y);
    doc.text((u.bonusBalanceUsdt || 0).toFixed(4), margin + 395, y);
    doc.text(
      `${(u.totalDepositedUsd || 0).toFixed(2)}/${(u.totalWithdrawnUsd || 0).toFixed(2)}`,
      margin + 475,
      y
    );
    doc.text((u.wagerCompletedUsd || 0).toFixed(2), margin + 575, y);
    doc.text(`${u.totalBetsCount || 0}/${u.totalTxCount || 0}`, margin + 655, y);
    doc.text(
      `${u.kycStatus.toUpperCase()} · ${u.twoFactorEnabled ? '2FA' : 'NO2FA'}${u.suspended ? ' · SUSP' : ''}`,
      margin + 715,
      y
    );
    y += 18;
  });

  doc.save(`hourdrop-all-users-stats-${Date.now()}.pdf`);
}
