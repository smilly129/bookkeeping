import { useState, useEffect } from 'react';
import {
  Table, Button, Select, Space, Tag, Modal, Form, InputNumber, Input, DatePicker, message, Popconfirm,
} from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined, ExportOutlined } from '@ant-design/icons';
import { supabase, type Customer, type Salesperson, type PurchaseSummary, CURRENCIES, PURCHASE_STATUSES } from '../../lib/supabase';
import dayjs from 'dayjs';

// 采购单展开行：显示关联流水
function LinkedTransactions({ purchaseId, customerId }: { purchaseId: string; customerId: string }) {
  const [linked, setLinked] = useState<any[]>([]);
  const [unlinked, setUnlinked] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadLinked();
  }, [purchaseId]);

  const loadLinked = async () => {
    setLoading(true);
    const [linkedRes, unlinkedRes] = await Promise.all([
      supabase.from('transactions').select('id, transaction_date, currency, amount, theoretical_cost, type, notes').eq('purchase_id', purchaseId).eq('is_deleted', false).order('transaction_date', { ascending: false }),
      supabase.from('transactions').select('id, transaction_date, currency, amount, theoretical_cost, type, notes').eq('customer_id', customerId).eq('business_type', 'purchase').eq('is_deleted', false).is('purchase_id', null).order('transaction_date', { ascending: false }),
    ]);
    if (linkedRes.data) setLinked(linkedRes.data);
    if (unlinkedRes.data) setUnlinked(unlinkedRes.data);
    setLoading(false);
  };

  const linkTx = async (txId: string) => {
    await supabase.from('transactions').update({ purchase_id: purchaseId }).eq('id', txId);
    message.success('已关联');
    loadLinked();
  };

  const unlinkTx = async (txId: string) => {
    await supabase.from('transactions').update({ purchase_id: null }).eq('id', txId);
    message.success('已取消关联');
    loadLinked();
  };

  const txColumns = (showUnlink: boolean) => [
    { title: '日期', dataIndex: 'transaction_date', key: 'date', width: 100 },
    { title: '币种', dataIndex: 'currency', key: 'cur', width: 60 },
    { title: '金额', dataIndex: 'amount', key: 'amt', width: 80, render: (v: number) => v?.toLocaleString() },
    { title: '理论成本', dataIndex: 'theoretical_cost', key: 'tc', width: 100, render: (v: number) => v != null ? `${v.toLocaleString()} RMB` : '—' },
    { title: '类型', dataIndex: 'type', key: 'type', width: 60, render: (t: string) => t === 'income' ? <Tag color="green">收</Tag> : <Tag color="red">付</Tag> },
    { title: '备注', dataIndex: 'notes', key: 'notes', ellipsis: true },
    ...(showUnlink ? [{
      title: '操作', key: 'act', width: 80,
      render: (_: any, r: any) => (
        <Button size="small" danger onClick={() => unlinkTx(r.id)}>取消关联</Button>
      ),
    }] : [{
      title: '操作', key: 'act', width: 60,
      render: (_: any, r: any) => (
        <Button size="small" type="primary" onClick={() => linkTx(r.id)}>关联</Button>
      ),
    }]),
  ];

  const linkedTotal = linked.reduce((s: number, t: any) => s + (t.theoretical_cost || t.amount || 0), 0);

  return (
    <div style={{ padding: '8px 24px' }}>
      <div style={{ marginBottom: 8 }}>
        <Tag color="blue">已关联 {linked.length} 笔，合计 {linkedTotal.toFixed(2)} RMB</Tag>
      </div>
      <Table columns={txColumns(true)} dataSource={linked} rowKey="id" size="small" loading={loading} pagination={false}
        locale={{ emptyText: '暂无关联流水' }} style={{ marginBottom: 12 }} />

      {unlinked.length > 0 && (
        <>
          <div style={{ marginBottom: 8, marginTop: 12, color: '#fa8c16', fontWeight: 600 }}>待关联流水（同客户）</div>
          <Table columns={txColumns(false)} dataSource={unlinked} rowKey="id" size="small" loading={loading} pagination={false} />
        </>
      )}
    </div>
  );
}

export default function AdminPurchases() {
  const [data, setData] = useState<PurchaseSummary[]>([]);
  const [combinedRows, setCombinedRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // 筛选
  const [filterSp, setFilterSp] = useState('');
  const [filterCust, setFilterCust] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterMonth, setFilterMonth] = useState(dayjs().format('YYYY-MM'));

  // 基础数据
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [salespersons, setSalespersons] = useState<Salesperson[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [custBySp, setCustBySp] = useState<Customer[]>([]);
  const [purchaseTxs, setPurchaseTxs] = useState<any[]>([]);

  // 弹窗
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<PurchaseSummary | null>(null);
  const [form, setForm] = useState({ customer_id: '', customer_code: '', currency: 'RMB', quoted_price: '', actual_cost: '', customer_deposit: '', status: 'in_progress', notes: '', biz_month: '' });

  // 批量添加
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchLoading, setBatchLoading] = useState(false);
  const [matchLoading, setMatchLoading] = useState(false);
  const [batchForm, setBatchForm] = useState({ spId: '', currency: 'RMB', status: 'in_progress', bizMonth: '', text: '' });
  const [batchPreview, setBatchPreview] = useState<{ line: number; code: string; quoted: number | null; actual: number | null; error?: string; isNew: boolean }[]>([]);

  useEffect(() => {
    loadLookups();
  }, []);

  useEffect(() => {
    loadData();
  }, [filterSp, filterCust, filterStatus, filterMonth]);

  const loadLookups = async () => {
    const [spRes, custRes, userRes] = await Promise.all([
      supabase.from('salespersons').select('*').order('name'),
      supabase.from('customers').select('*').order('code'),
      supabase.from('users').select('id, name'),
    ]);
    if (spRes.data) setSalespersons(spRes.data);
    if (custRes.data) setCustomers(custRes.data);
    if (userRes.data) setUsers(userRes.data);
  };

  const loadData = async () => {
    setLoading(true);
    const { data: raw } = await supabase.from('purchase_summary').select('*').order('created_at', { ascending: false });

    // 提前加载关联流水，用于按打款日期筛选
    const purchaseIds = (raw as PurchaseSummary[] || []).map(p => p.id);
    let allLinked: any[] = [];
    if (purchaseIds.length > 0) {
      const { data } = await supabase.from('transactions')
        .select('id, transaction_date, currency, amount, exchange_rate, theoretical_cost, purchase_id, type')
        .in('purchase_id', purchaseIds).eq('is_deleted', false)
        .order('transaction_date', { ascending: false });
      allLinked = data || [];
    }
    // 每个采购单的关联流水日期集合
    const txDatesMap = new Map<string, string[]>();
    allLinked.forEach(t => {
      if (!txDatesMap.has(t.purchase_id)) txDatesMap.set(t.purchase_id, []);
      txDatesMap.get(t.purchase_id)!.push(t.transaction_date);
    });

    if (raw) {
      let rows = raw as PurchaseSummary[];
      if (filterSp) rows = rows.filter(r => r.salesperson_id === filterSp);
      if (filterCust) rows = rows.filter(r => r.customer_id === filterCust);
      if (filterStatus) rows = rows.filter(r => r.status === filterStatus);
      if (filterMonth) rows = rows.filter(r => {
        // 归属月份: 手动指定 > 关联流水的打款日期 > 创建日期
        if ((r as any).biz_month) return (r as any).biz_month === filterMonth;
        const dates = txDatesMap.get(r.id);
        if (dates && dates.length > 0) return dates.some(d => (d || '').startsWith(filterMonth));
        return (r.created_at || '').startsWith(filterMonth);
      });

      // 同客户存款池：按日期先后自动抵扣后续采购单
      const custGroups = new Map<string, PurchaseSummary[]>();
      rows.forEach(r => {
        if (!custGroups.has(r.customer_id)) custGroups.set(r.customer_id, []);
        custGroups.get(r.customer_id)!.push(r);
      });

      custGroups.forEach((purchases) => {
        purchases.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        let depositPool = 0;
        purchases.forEach(p => {
          depositPool += (p.customer_deposit || 0);
          // 用存款池抵扣当前采购单的 shortfall
          if (depositPool > 0 && (p as any).shortfall > 0) {
            const used = Math.min(depositPool, (p as any).shortfall);
            (p as any).shortfall = Math.max(0, (p as any).shortfall - used);
            depositPool -= used;
            (p as any)._deposit_applied = used;
          }
        });
      });

      setData(rows);
    }

    // 加载采购流水（数据表格中标记为采购的 transactions）
    let txQuery = supabase.from('transactions').select(`
      id, transaction_date, customer_id, currency, amount, notes, type, theoretical_cost, business_type, purchase_id
    `).not('customer_id', 'is', null).eq('is_deleted', false).order('transaction_date', { ascending: false }).limit(200);
    if (filterCust) txQuery = txQuery.eq('customer_id', filterCust);
    const { data: txs } = await txQuery;
    if (txs) setPurchaseTxs(txs);

    // 合并采购单 + 流水：一行 = 采购单 + 一笔关联流水
    const linkedMap = new Map<string, any[]>();
    allLinked.forEach(t => {
      if (!linkedMap.has(t.purchase_id)) linkedMap.set(t.purchase_id, []);
      linkedMap.get(t.purchase_id)!.push(t);
    });

    const combined: any[] = [];
    for (const p of (raw as PurchaseSummary[] || [])) {
      const linked = linkedMap.get(p.id) || [];
      if (linked.length > 0) {
        linked.forEach((t, i) => {
          combined.push({
            ...p,
            tx_date: t.transaction_date, tx_currency: t.currency, tx_amount: t.amount,
            tx_rate: t.exchange_rate, tx_cost: t.theoretical_cost,
            _txType: t.type,
            _showPrice: i === 0,  // 只有第一行显示报价/利润
          });
        });
      } else {
        combined.push({ ...p, tx_date: '', tx_currency: '', tx_amount: null, tx_rate: null, tx_cost: null, _txType: '', _showPrice: true });
      }
    }
    let filteredCombined = combined;
    if (filterMonth) filteredCombined = filteredCombined.filter(r => {
      // 归属月份: 手动指定 > 打款日期 > 创建日期
      if (r.biz_month) return r.biz_month === filterMonth;
      if (r.tx_date) return (r.tx_date || '').startsWith(filterMonth);
      return (r.created_at || '').startsWith(filterMonth);
    });
    if (filterCust) filteredCombined = filteredCombined.filter(r => r.customer_id === filterCust);
    else if (filterSp) filteredCombined = filteredCombined.filter(r => r.salesperson_id === filterSp);
    setCombinedRows(filteredCombined);

    setLoading(false);
  };

  const openAdd = () => {
    setEditingRow(null);
    setForm({ customer_id: '', customer_code: '', currency: 'RMB', quoted_price: '', actual_cost: '', customer_deposit: '', status: 'in_progress', notes: '', biz_month: '' });
    setModalOpen(true);
  };

  const openEdit = (r: PurchaseSummary) => {
    setEditingRow(r);
    setForm({
      customer_id: r.customer_id,
      customer_code: r.customer_code || '',
      currency: r.currency,
      quoted_price: r.quoted_price != null ? String(r.quoted_price) : '',
      actual_cost: r.actual_cost != null ? String(r.actual_cost) : '',
      customer_deposit: r.customer_deposit != null ? String(r.customer_deposit) : '',
      status: r.status,
      notes: r.notes || '',
      biz_month: r.biz_month || '',
    });
    setModalOpen(true);
  };

  // 查找或自动创建客户（单独新增和批量添加共用）
  const ensureCustomer = async (code: string, spId: string): Promise<{ custId: string; salespersonId: string; created: boolean }> => {
    const found = customers.find(c => c.code.toUpperCase() === code.toUpperCase());
    if (found) return { custId: found.id, salespersonId: found.salesperson_id || spId, created: false };
    const { data: newCust } = await supabase.from('customers').insert({
      code: code.toUpperCase(),
      salesperson_id: spId || null,
    }).select('id').single();
    if (newCust) {
      await loadLookups();
      return { custId: newCust.id, salespersonId: spId, created: true };
    }
    throw new Error('客户创建失败');
  };

  // 子集匹配: 未关联流水中找 1~3 笔组合，理论成本合计与报价差 ≤1 元（笔数少优先，其次差额小）
  const findMatch = (txs: { id: string; cost: number }[], target: number): { ids: string[]; diff: number; totalCost: number } | null => {
    const tol = 1;
    let best: { ids: string[]; diff: number; totalCost: number } | null = null;
    const consider = (ids: string[], sum: number) => {
      const d = Math.abs(sum - target);
      if (d > tol) return;
      if (!best || ids.length < best.ids.length || (ids.length === best.ids.length && d < best.diff - 1e-9)) {
        best = { ids, diff: d, totalCost: sum };
      }
    };
    txs.forEach(t => consider([t.id], t.cost));
    for (let i = 0; i < txs.length; i++)
      for (let j = i + 1; j < txs.length; j++)
        consider([txs[i].id, txs[j].id], txs[i].cost + txs[j].cost);
    for (let i = 0; i < txs.length; i++)
      for (let j = i + 1; j < txs.length; j++)
        for (let k = j + 1; k < txs.length; k++)
          consider([txs[i].id, txs[j].id, txs[k].id], txs[i].cost + txs[j].cost + txs[k].cost);
    return best;
  };

  // 自动匹配该客户未关联的采购流水（子集匹配，不限日期，容差1元内自动关联）
  const autoMatchPurchase = async (purchaseId: string, custId: string, quotedPrice: number): Promise<{ kind: 'success' | 'warning' | 'info' | ''; text: string; count: number }> => {
    const { data: matchTxs } = await supabase.from('transactions')
      .select('id, theoretical_cost, amount')
      .eq('customer_id', custId)
      .eq('business_type', 'purchase')
      .eq('is_deleted', false)
      .is('purchase_id', null);
    if (!matchTxs || matchTxs.length === 0) return { kind: '', text: '', count: 0 };
    const txs = matchTxs.map((t: any) => ({ id: t.id, cost: t.theoretical_cost || t.amount || 0 }));
    const match = findMatch(txs, quotedPrice);
    if (match) {
      for (const id of match.ids) {
        await supabase.from('transactions').update({ purchase_id: purchaseId }).eq('id', id);
      }
      const deposit = match.totalCost > quotedPrice ? `（客户多打 ${(match.totalCost - quotedPrice).toFixed(2)}元，记为存款）` : '';
      return { kind: 'success', text: `已自动关联 ${match.ids.length} 笔流水（合计${match.totalCost.toFixed(2)}元）${deposit}`, count: match.ids.length };
    }
    const totalCost = txs.reduce((s, t) => s + t.cost, 0);
    if (totalCost > quotedPrice) {
      return { kind: 'info', text: `客户未关联打款合计${totalCost.toFixed(2)}元，超出报价${quotedPrice}共${(totalCost - quotedPrice).toFixed(2)}元，但无法按报价拆开匹配`, count: 0 };
    }
    if (totalCost > 0) {
      return { kind: 'warning', text: `⚠️ 客户未关联打款合计${totalCost.toFixed(2)}元，距报价${quotedPrice}还差${(quotedPrice - totalCost).toFixed(2)}元，已标记待补款`, count: 0 };
    }
    return { kind: '', text: '', count: 0 };
  };

  const save = async () => {
    const code = form.customer_code.trim().toUpperCase();
    if (!code) { message.error('请输入客户代号'); return; }
    if (!form.currency) { message.error('请选择币种'); return; }

    // 查找或自动创建客户
    const { custId, salespersonId } = await ensureCustomer(code, salespersons[0]?.id || '');

    const payload: any = {
      customer_id: custId,
      salesperson_id: salespersonId || salespersons[0]?.id || '',
      currency: form.currency,
      quoted_price: form.quoted_price ? parseFloat(form.quoted_price) : null,
      actual_cost: form.actual_cost ? parseFloat(form.actual_cost) : null,
      customer_deposit: form.customer_deposit ? parseFloat(form.customer_deposit) : 0,
      status: form.status,
      notes: form.notes || null,
      biz_month: form.biz_month || null,
      user_id: users[0]?.id || '',
    };
    const quotedPrice = payload.quoted_price || 0;
    let purchaseId = editingRow?.id || '';

    if (editingRow) {
      payload.updated_at = new Date().toISOString();
      await supabase.from('purchases').update(payload).eq('id', editingRow.id);
      message.success('已更新');
    } else {
      const { data: inserted, error: insertErr } = await supabase.from('purchases').insert(payload).select('id').single();
      if (insertErr) { message.error('添加失败: ' + insertErr.message); setModalOpen(false); return; }
      if (inserted) purchaseId = inserted.id;
      message.success('已添加');
    }

    // 自动匹配：查找该客户未关联的采购流水
    if (purchaseId && custId && quotedPrice > 0) {
      const matchResult = await autoMatchPurchase(purchaseId, custId, quotedPrice);
      if (matchResult.text) {
        if (matchResult.kind === 'success') message.success(matchResult.text);
        else if (matchResult.kind === 'warning') message.warning(matchResult.text);
        else message.info(matchResult.text);
      }
    }

    setModalOpen(false);
    loadData();
  };

  // 批量添加：解析文本
  const parseBatch = () => {
    const lines = batchForm.text.split(/\r?\n/);
    const rows: { line: number; code: string; quoted: number | null; actual: number | null; error?: string; isNew: boolean }[] = [];
    lines.forEach((raw, idx) => {
      const line = raw.trim();
      if (!line) return;
      const parts = line.split(/[\s\t]+/).filter(Boolean);
      if (parts.length < 2 || parts.length > 3) {
        rows.push({ line: idx + 1, code: '', quoted: null, actual: null, isNew: false, error: '格式不对：应为 客户代号 报价 实际支出' });
        return;
      }
      const code = parts[0].toUpperCase();
      const quoted = parseFloat(parts[1]);
      if (isNaN(quoted)) {
        rows.push({ line: idx + 1, code, quoted: null, actual: null, isNew: false, error: '报价不是数字' });
        return;
      }
      let actual: number | null = null;
      if (parts.length >= 3) {
        actual = parseFloat(parts[2]);
        if (isNaN(actual)) {
          rows.push({ line: idx + 1, code, quoted, actual: null, isNew: false, error: '实际支出不是数字' });
          return;
        }
      }
      const isNew = !customers.some(c => c.code.toUpperCase() === code);
      rows.push({ line: idx + 1, code, quoted, actual, isNew });
    });
    setBatchPreview(rows);
    if (rows.length === 0) message.info('没有可解析的内容');
  };

  // 批量添加：保存
  const saveBatch = async () => {
    const valid = batchPreview.filter(r => !r.error);
    if (valid.length === 0) { message.warning('没有可保存的行，请先点「解析预览」'); return; }
    const spId = batchForm.spId || salespersons[0]?.id || '';
    setBatchLoading(true);
    let ok = 0, newCust = 0, matched = 0;
    const errors: string[] = [];
    // 同一批里相同代号只创建一次客户
    const custCache = new Map<string, { custId: string; created: boolean }>();
    for (const r of valid) {
      try {
        let entry = custCache.get(r.code);
        if (!entry) {
          const res = await ensureCustomer(r.code, spId);
          entry = { custId: res.custId, created: res.created };
          custCache.set(r.code, entry);
        }
        if (entry.created) newCust++;
        const { data: inserted, error: insertErr } = await supabase.from('purchases').insert({
          customer_id: entry.custId,
          salesperson_id: spId,
          currency: batchForm.currency,
          quoted_price: r.quoted,
          actual_cost: r.actual,
          customer_deposit: 0,
          status: batchForm.status,
          biz_month: batchForm.bizMonth || null,
          user_id: users[0]?.id || '',
        }).select('id').single();
        if (insertErr) { errors.push(`第${r.line}行 ${r.code}: ${insertErr.message}`); continue; }
        ok++;
        if (inserted && entry.custId && r.quoted && r.quoted > 0) {
          const res = await autoMatchPurchase(inserted.id, entry.custId, r.quoted);
          if (res.kind === 'success') matched++;
        }
      } catch (e: any) {
        errors.push(`第${r.line}行 ${r.code}: ${e?.message || '保存失败'}`);
      }
    }
    message.success(`批量添加完成：成功 ${ok} 条，新建客户 ${newCust} 个，自动匹配流水 ${matched} 条` +
      (errors.length ? `；失败 ${errors.length} 行：${errors.join('；')}` : ''));
    setBatchLoading(false);
    setBatchOpen(false);
    setBatchForm({ spId: '', currency: 'RMB', status: 'in_progress', bizMonth: '', text: '' });
    setBatchPreview([]);
    loadLookups();
    loadData();
  };

  const deleteRow = async (id: string) => {
    await supabase.from('purchases').delete().eq('id', id);
    message.success('已删除');
    loadData();
  };

  // 一键自动匹配：扫描全部待补款采购单，逐张做子集匹配
  const autoMatchAll = async () => {
    const pending = data
      .filter(d => d.status === 'in_progress' && d.shortfall > 1 && d.quoted_price && d.quoted_price > 0)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    if (pending.length === 0) { message.info('没有待匹配的采购单'); return; }
    setMatchLoading(true);
    let matchedN = 0, linkedN = 0, warned = 0;
    for (const p of pending) {
      const res = await autoMatchPurchase(p.id, p.customer_id, p.quoted_price as number);
      if (res.kind === 'success') { matchedN++; linkedN += res.count; }
      else if (res.kind === 'warning') warned++;
    }
    setMatchLoading(false);
    message.success(`自动匹配完成：匹配成功 ${matchedN} 张采购单、关联 ${linkedN} 笔流水${warned ? `；${warned} 张仍待补款` : ''}`);
    loadData();
  };

  const handleExport = () => {
    const tHeaders = ['客户代号', '打款日期', '币种', '金额', '汇率', '理论成本', '报价', '实际支出', '利润', '状态'];
    const tRows = combinedRows.map(r => [
      r.customer_code, r.tx_date || '未打款', r.tx_currency || '', r.tx_amount || '',
      r.tx_rate || '', r.tx_cost || '', r.quoted_price || '', r.actual_cost || '',
      r.profit || '', r.tx_date && r.shortfall <= 1 ? '已匹配' : r.shortfall > 1 ? `待补${r.shortfall}` : '未打款',
    ]);

    // 未关联流水
    const unlinked = purchaseTxs.filter((t: any) => !t.purchase_id);
    const uHeaders = ['', '--- 未关联流水 ---', '', '', '', '', '', '', '', ''];
    const uSubHeaders = ['客户', '日期', '币种', '金额', '理论成本', '业务类型', '备注', '', '', ''];
    const uRows = unlinked.map((t: any) => {
      const c = customers.find(x => x.id === t.customer_id);
      return [c?.code || '', t.transaction_date, t.currency, t.amount, t.theoretical_cost || '', t.business_type || '', t.notes || '', '', '', ''];
    });

    const lines = [tHeaders, ...tRows.map(r => r.map(c => `"${c ?? ''}"`).join(','))];
    if (uRows.length > 0) {
      lines.push(uHeaders.map(c => `"${c ?? ''}"`).join(','));
      lines.push(uSubHeaders.map(c => `"${c ?? ''}"`).join(','));
      lines.push(...uRows.map(r => r.map(c => `"${c ?? ''}"`).join(',')));
    }

    const csv = lines.join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `采购总览_${dayjs().format('YYYYMMDD')}.csv`;
    a.click();
    message.success('导出成功');
  };

  const columns = [
    {
      title: '客户代号', dataIndex: 'customer_code', key: 'customer', width: 110,
      render: (c: string) => <Tag color="blue" style={{ fontWeight: 600 }}>{c}</Tag>,
    },
    { title: '业务员', dataIndex: 'salesperson_name', key: 'sp', width: 80 },
    { title: '币种', dataIndex: 'currency', key: 'currency', width: 60 },
    {
      title: '报价', dataIndex: 'quoted_price', key: 'price', width: 90,
      render: (v: number) => v != null ? v.toLocaleString() : '—',
    },
    {
      title: '实际支出', dataIndex: 'actual_cost', key: 'cost', width: 90,
      render: (v: number) => v != null ? v.toLocaleString() : '—',
    },
    {
      title: '存款', dataIndex: 'customer_deposit', key: 'deposit', width: 100,
      render: (v: number, r: any) => {
        if (!v) return '—';
        if (r._deposit_applied > 0 && r._deposit_applied >= v - 0.01) return <Tag color="default">已使用 {v.toLocaleString()}</Tag>;
        if (r._deposit_applied > 0) return <span>{v.toLocaleString()} <Tag color="processing" style={{ fontSize: 11 }}>已用{r._deposit_applied.toLocaleString()}</Tag></span>;
        return <span style={{ color: '#1677ff' }}>{v.toLocaleString()}</span>;
      },
    },
    {
      title: '已收款', dataIndex: 'total_received', key: 'received', width: 90,
      render: (v: number) => v != null ? <span style={{ color: '#52c41a' }}>{v.toLocaleString()}</span> : '—',
    },
    {
      title: '待补款', dataIndex: 'shortfall', key: 'shortfall', width: 100,
      render: (v: number) => {
        if (v > 0) return <Tag color="error">⚠️ 差 {v.toLocaleString()}</Tag>;
        if (v <= 0 && v != null) return <Tag color="success">✓ 已收齐</Tag>;
        return '—';
      },
    },
    {
      title: '采购利润', dataIndex: 'profit', key: 'profit', width: 100,
      render: (v: number) => {
        if (v == null) return '—';
        return <span style={{ fontWeight: 600, color: v >= 0 ? '#52c41a' : '#ff4d4f' }}>{v >= 0 ? '+' : ''}{v.toLocaleString()}</span>;
      },
    },
    {
      title: '状态', dataIndex: 'status', key: 'status', width: 80,
      render: (s: string) => s === 'completed' ? <Tag color="green">已完成</Tag> : <Tag color="blue">进行中</Tag>,
    },
    { title: '备注', dataIndex: 'notes', key: 'notes', width: 150, ellipsis: true, render: (v: string) => v || '—' },
    {
      title: '操作', key: 'actions', width: 100, fixed: 'right' as const,
      render: (_: any, r: PurchaseSummary) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(r)} />
          <Popconfirm title="确定删除?" onConfirm={() => deleteRow(r.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  // 统计
  const totalProfit = data.reduce((s, r) => s + (r.profit || 0), 0);
  const pendingShortfall = data.filter(r => r.shortfall > 1).length;
  const totalShortfall = data.reduce((s, r) => s + Math.max(0, r.shortfall), 0);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}>🛒 采购管理</h2>
        <Space>
          <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>新增采购</Button>
          <Button icon={<PlusOutlined />} onClick={() => {
            setBatchForm({ spId: salespersons[0]?.id || '', currency: 'RMB', status: 'in_progress', bizMonth: '', text: '' });
            setBatchPreview([]);
            setBatchOpen(true);
          }}>批量添加</Button>
          <Button loading={matchLoading} onClick={autoMatchAll}>一键自动匹配</Button>
          <Button icon={<ExportOutlined />} onClick={handleExport}>导出CSV</Button>
          <Button onClick={async () => {
            const monthStart = dayjs().startOf('month').toISOString();
            const ids = data.filter(d => d.status === 'in_progress').map(d => d.id);
            if (ids.length === 0) { message.info('没有进行中的采购单'); return; }
            for (const id of ids) {
              await supabase.from('purchases').update({ status: 'completed', updated_at: new Date().toISOString() }).eq('id', id);
            }
            message.success(`本月 ${ids.length} 笔采购已标记完成`);
            loadData();
          }}>本月完成</Button>
        </Space>
      </div>

      {/* 月份选择 */}
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginBottom: 12, gap: 12 }}>
        <Button size="small" onClick={() => setFilterMonth(dayjs(filterMonth).subtract(1, 'month').format('YYYY-MM'))}>◀ 上月</Button>
        <DatePicker
          picker="month"
          value={dayjs(filterMonth)}
          onChange={(d) => setFilterMonth(d ? d.format('YYYY-MM') : '')}
          allowClear={false}
          style={{ width: 140 }}
        />
        <Button size="small" onClick={() => setFilterMonth(dayjs(filterMonth).add(1, 'month').format('YYYY-MM'))}>下月 ▶</Button>
      </div>

      {/* 统计卡片 */}
      <Space wrap style={{ marginBottom: 16 }}>
        <Tag color="blue" style={{ padding: '4px 12px', fontSize: 14 }}>采购利润: {totalProfit >= 0 ? '+' : ''}{totalProfit.toLocaleString()}</Tag>
        <Tag color="red" style={{ padding: '4px 12px', fontSize: 14 }}>待补款 {pendingShortfall} 笔，共 {totalShortfall.toLocaleString()}</Tag>
        <Tag color="green" style={{ padding: '4px 12px', fontSize: 14 }}>已匹配 {data.filter(d => d.total_received > 0 && d.shortfall <= 1).length} 笔</Tag>
      </Space>

      {/* 总览表：客户代号 打款日期 币种 汇率 理论成本 报价 实际支出 */}
      <h3 style={{ marginBottom: 8 }}>📊 采购总览</h3>
      <Table
        columns={[
          { title: '客户代号', dataIndex: 'customer_code', key: 'c', width: 100, render: (c: string) => <Tag color="blue">{c}</Tag> },
          {
            title: '归属月份', key: 'bm', width: 120,
            render: (_: any, r: any) => r._showPrice ? (
              <DatePicker
                picker="month" size="small" allowClear
                value={r.biz_month ? dayjs(r.biz_month) : undefined}
                placeholder={r.tx_date ? r.tx_date.slice(0, 7) : (r.created_at || '').slice(0, 7)}
                style={{ width: 112 }}
                onChange={async (d) => {
                  await supabase.from('purchases').update({ biz_month: d ? d.format('YYYY-MM') : null, updated_at: new Date().toISOString() }).eq('id', r.id);
                  message.success(d ? '已设置归属月份' : '已恢复自动');
                  loadData();
                }}
              />
            ) : '',
          },
          { title: '日期', dataIndex: 'tx_date', key: 'd', width: 100, render: (v: string) => v || '—' },
          {
            title: '收/付', key: 'io', width: 55,
            render: (_: any, r: any) => r._txType === 'expense' ? <Tag color="red">付</Tag> : r.tx_date ? <Tag color="green">收</Tag> : null,
          },
          { title: '币种', dataIndex: 'tx_currency', key: 'cur', width: 60, render: (v: string) => v || '—' },
          { title: '金额', dataIndex: 'tx_amount', key: 'amt', width: 90, render: (v: number) => v != null ? v.toLocaleString() : '—' },
          { title: '汇率', dataIndex: 'tx_rate', key: 'rate', width: 70, render: (v: number) => v != null ? v : '—' },
          { title: '理论成本', dataIndex: 'tx_cost', key: 'tc', width: 100, render: (v: number) => v != null ? `${v.toLocaleString()} RMB` : '—' },
          { title: '报价', key: 'qp', width: 90, render: (_: any, r: any) => r._showPrice ? (r.quoted_price != null ? r.quoted_price.toLocaleString() : '—') : '' },
          { title: '实际支出', key: 'ac', width: 90, render: (_: any, r: any) => r._showPrice ? (r.actual_cost != null ? r.actual_cost.toLocaleString() : '—') : '' },
          { title: '存款', key: 'dp', width: 100, render: (_: any, r: any) => {
            if (!r._showPrice || !r.customer_deposit) return '';
            if (r._deposit_applied > 0 && r._deposit_applied >= r.customer_deposit - 0.01) return <Tag color="default">已使用 {r.customer_deposit.toLocaleString()}</Tag>;
            return <span style={{ color: '#1677ff' }}>{r.customer_deposit.toLocaleString()}</span>;
          }},
          { title: '利润', key: 'pf', width: 80, render: (_: any, r: any) => r._showPrice && r.profit != null ? <span style={{ color: r.profit >= 0 ? '#52c41a' : '#ff4d4f' }}>{r.profit.toLocaleString()}</span> : '' },
          {
            title: '状态', key: 'st', width: 80,
            render: (_: any, r: any) => {
              if (!r._showPrice) return '';
              if (r.tx_date && r.shortfall <= 1) return <Tag color="green">已匹配</Tag>;
              if (r.shortfall > 1) return <Tag color="red">待补{r.shortfall.toLocaleString()}</Tag>;
              if (!r.tx_date) return <Tag>未打款</Tag>;
              return <Tag>—</Tag>;
            },
          },
        ]}
        dataSource={combinedRows}
        rowKey={(r, i) => `${r.id}-${i}`}
        loading={loading}
        scroll={{ x: 1000 }}
        pagination={{ pageSize: 30, showTotal: (t) => `共 ${t} 条` }}
        size="small"
        style={{ marginBottom: 24 }}
      />

      {/* 筛选 */}
      <Space wrap style={{ marginBottom: 16 }}>
        <Select
          placeholder="按业务员" allowClear style={{ width: 120 }}
          value={filterSp || undefined} onChange={(v) => { setFilterSp(v || ''); setCustBySp(v ? customers.filter(c => c.salesperson_id === v) : []); }}
          options={salespersons.map(s => ({ label: s.name, value: s.id }))}
        />
        <Select
          placeholder="按客户" allowClear style={{ width: 140 }}
          value={filterCust || undefined} onChange={(v) => setFilterCust(v || '')}
          options={(filterSp ? custBySp : customers).map(c => ({ label: c.code, value: c.id }))}
          showSearch
          filterOption={(input, option) => (option?.label as string)?.toLowerCase().includes(input.toLowerCase())}
        />
        <Select
          placeholder="按状态" allowClear style={{ width: 110 }}
          value={filterStatus || undefined} onChange={(v) => setFilterStatus(v || '')}
          options={PURCHASE_STATUSES.map(s => ({ label: s.label, value: s.value }))}
        />
      </Space>

      {/* 区域一：已匹配采购单 */}
      <h3 style={{ marginBottom: 8, color: '#52c41a' }}>✅ 已匹配采购单</h3>
      <Table
        columns={columns}
        dataSource={data.filter(d => d.total_received > 0 && d.shortfall <= 1)}
        rowKey="id"
        loading={loading}
        scroll={{ x: 1100 }}
        pagination={false}
        size="small"
        style={{ marginBottom: 24 }}
        expandable={{
          expandedRowRender: (record: PurchaseSummary) => (
            <LinkedTransactions purchaseId={record.id} customerId={record.customer_id} />
          ),
          rowExpandable: () => true,
        }}
        locale={{ emptyText: '暂无已匹配采购单' }}
      />

      {/* 区域二：待补款采购单 */}
      <h3 style={{ marginBottom: 8, color: '#ff4d4f' }}>🔴 待补款 / 未匹配采购单</h3>
      <Table
        columns={columns.map(c => c.key === 'shortfall' ? {
          ...c,
          title: '待补款/操作',
          width: 160,
          render: (v: number, r: PurchaseSummary) => (
            <Space size="small">
              {v > 1 ? <Tag color="error">⚠️ 差 {v.toLocaleString()}</Tag>
               : r.total_received === 0 ? <Tag color="default">未打款</Tag>
               : <Tag color="success">✓ 已收齐</Tag>}
              <Popconfirm title="确认补款已完成?" onConfirm={async () => {
                await supabase.from('purchases').update({ status: 'completed', updated_at: new Date().toISOString() }).eq('id', r.id);
                message.success('已标记完成');
                loadData();
              }}>
                <Button size="small" type="link" style={{ padding: 0 }}>完成补款</Button>
              </Popconfirm>
            </Space>
          ),
        } : c)}
        dataSource={data.filter(d => d.shortfall > 1 || d.total_received === 0)}
        rowKey="id"
        loading={loading}
        scroll={{ x: 1100 }}
        pagination={false}
        size="small"
        style={{ marginBottom: 24 }}
        expandable={{
          expandedRowRender: (record: PurchaseSummary) => (
            <LinkedTransactions purchaseId={record.id} customerId={record.customer_id} />
          ),
          rowExpandable: () => true,
        }}
        locale={{ emptyText: '暂无待补款采购单' }}
      />

      {/* 区域三：未关联流水 */}
      <h3 style={{ marginBottom: 8, color: '#1677ff' }}>📋 未关联流水（待匹配）</h3>
      <Table
        columns={[
          { title: '日期', dataIndex: 'transaction_date', key: 'date', width: 100 },
          {
            title: '客户', dataIndex: 'customer_id', key: 'cust', width: 100,
            render: (_: any, r: any) => {
              const c = customers.find(x => x.id === r.customer_id);
              return c ? <Tag color="blue">{c.code}</Tag> : '—';
            },
          },
          { title: '币种', dataIndex: 'currency', key: 'cur', width: 60 },
          { title: '金额', dataIndex: 'amount', key: 'amt', width: 100, render: (v: number) => v?.toLocaleString() },
          { title: '理论成本', dataIndex: 'theoretical_cost', key: 'tc', width: 100, render: (v: number) => v != null ? `${v.toLocaleString()} RMB` : '—' },
          {
            title: '业务类型', dataIndex: 'business_type', key: 'bt', width: 70,
            render: (t: string) => t === 'purchase' ? <Tag color="purple">采购</Tag> : <Tag>{t || '—'}</Tag>,
          },
          { title: '备注', dataIndex: 'notes', key: 'notes', ellipsis: true, render: (v: string) => v || '—' },
        ]}
        dataSource={(() => {
          // 只显示未关联的（purchase_id 为 null）+ 按月份过滤
          let unlinked = purchaseTxs.filter((t: any) => !t.purchase_id);
          if (filterMonth) unlinked = unlinked.filter((t: any) => (t.transaction_date || '').startsWith(filterMonth));
          return unlinked;
        })()}
        rowKey="id"
        loading={loading}
        pagination={false}
        size="small"
        locale={{ emptyText: '暂无未关联流水' }}
      />

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editingRow ? '编辑采购' : '新增采购'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={save}
        destroyOnClose
        width={500}
      >
        <Form layout="vertical">
          <Form.Item label="客户代号" required>
            <Input
              value={form.customer_code}
              onChange={(e) => {
                const code = e.target.value.toUpperCase();
                const found = customers.find(c => c.code.toUpperCase() === code);
                setForm({ ...form, customer_code: e.target.value, customer_id: found?.id || '' });
              }}
              placeholder="直接输入客户代号"
              style={{ fontFamily: 'monospace' }}
            />
            {form.customer_code && !customers.find(c => c.code.toUpperCase() === form.customer_code.toUpperCase()) && (
              <div style={{ fontSize: 11, color: '#fa8c16', marginTop: 2 }}>新客户，保存时自动创建</div>
            )}
            {form.customer_code && customers.find(c => c.code.toUpperCase() === form.customer_code.toUpperCase()) && (
              <div style={{ fontSize: 11, color: '#52c41a', marginTop: 2 }}>✅ 已匹配</div>
            )}
          </Form.Item>
          <Form.Item label="币种" required>
            <Select
              value={form.currency || undefined}
              onChange={(v) => setForm({ ...form, currency: v || '' })}
              options={CURRENCIES.filter(Boolean).map(c => ({ label: c, value: c }))}
              placeholder="选择币种"
            />
          </Form.Item>
          <Space>
            <Form.Item label="采购报价">
              <InputNumber value={form.quoted_price ? parseFloat(form.quoted_price) : undefined}
                onChange={(v) => setForm({ ...form, quoted_price: v != null ? String(v) : '' })}
                placeholder="对客户的报价" style={{ width: 160 }} />
            </Form.Item>
            <Form.Item label="实际支出">
              <InputNumber value={form.actual_cost ? parseFloat(form.actual_cost) : undefined}
                onChange={(v) => setForm({ ...form, actual_cost: v != null ? String(v) : '' })}
                placeholder="实际花费" style={{ width: 160 }} />
            </Form.Item>
          </Space>
          <Form.Item label="客户存款">
            <InputNumber value={form.customer_deposit ? parseFloat(form.customer_deposit) : undefined}
              onChange={(v) => setForm({ ...form, customer_deposit: v != null ? String(v) : '' })}
              placeholder="客户多打暂存的钱" style={{ width: 160 }} min={0} />
          </Form.Item>
          <Form.Item label="状态">
            <Select
              value={form.status}
              onChange={(v) => setForm({ ...form, status: v })}
              options={PURCHASE_STATUSES.map(s => ({ label: s.label, value: s.value }))}
            />
          </Form.Item>
          <Form.Item label="归属月份">
            <DatePicker
              picker="month" allowClear
              value={form.biz_month ? dayjs(form.biz_month) : undefined}
              onChange={(d) => setForm({ ...form, biz_month: d ? d.format('YYYY-MM') : '' })}
              placeholder="自动（按打款日期）"
              style={{ width: 200 }}
            />
          </Form.Item>
          <Form.Item label="备注">
            <Input.TextArea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
          </Form.Item>
          {/* 预览利润 */}
          {(form.quoted_price || form.actual_cost) && (
            <div style={{ padding: 8, background: '#f6ffed', borderRadius: 4, marginBottom: 12, fontSize: 13 }}>
              客户应付款 = {form.quoted_price ? parseFloat(form.quoted_price).toLocaleString() : '?'} + {form.customer_deposit ? parseFloat(form.customer_deposit).toLocaleString() : '0'}（存款） = {' '}
              <strong>{(parseFloat(form.quoted_price || '0') + parseFloat(form.customer_deposit || '0')).toLocaleString()}</strong>
              {form.actual_cost && (
                <span style={{ marginLeft: 16 }}>
                  采购利润 = <strong style={{ color: (parseFloat(form.quoted_price || '0') - parseFloat(form.actual_cost)) >= 0 ? '#52c41a' : '#ff4d4f' }}>
                    {(parseFloat(form.quoted_price || '0') - parseFloat(form.actual_cost)).toLocaleString()}
                  </strong>
                </span>
              )}
            </div>
          )}
        </Form>
      </Modal>

      {/* 批量添加弹窗 */}
      <Modal
        title="批量添加采购"
        open={batchOpen}
        onCancel={() => setBatchOpen(false)}
        onOk={saveBatch}
        okText="确认批量添加"
        confirmLoading={batchLoading}
        width={680}
      >
        <Space wrap style={{ marginBottom: 12 }}>
          <Select
            placeholder="业务员（新客户挂到该业务员）" style={{ width: 220 }}
            value={batchForm.spId || undefined}
            onChange={(v) => setBatchForm({ ...batchForm, spId: v || '' })}
            options={salespersons.map(s => ({ label: s.name, value: s.id }))}
          />
          <Select style={{ width: 100 }} value={batchForm.currency}
            onChange={(v) => setBatchForm({ ...batchForm, currency: v })}
            options={CURRENCIES.filter(Boolean).map(c => ({ label: c, value: c }))}
          />
          <Select style={{ width: 110 }} value={batchForm.status}
            onChange={(v) => setBatchForm({ ...batchForm, status: v })}
            options={PURCHASE_STATUSES.map(s => ({ label: s.label, value: s.value }))}
          />
          <DatePicker
            picker="month" allowClear
            value={batchForm.bizMonth ? dayjs(batchForm.bizMonth) : undefined}
            onChange={(d) => setBatchForm({ ...batchForm, bizMonth: d ? d.format('YYYY-MM') : '' })}
            placeholder="归属月份(自动)"
            style={{ width: 140 }}
          />
        </Space>
        <Input.TextArea
          rows={10}
          value={batchForm.text}
          onChange={(e) => setBatchForm({ ...batchForm, text: e.target.value })}
          placeholder={'每行一条：客户代号 报价 实际支出（空格隔开，实际支出可省略）\n例：\nZY4567 2599 2400\nBF9009 16005 11005\n客户代号不存在会自动创建，保存后自动匹配流水'}
        />
        <div style={{ marginTop: 8 }}>
          <Button onClick={parseBatch}>解析预览</Button>
          <span style={{ marginLeft: 12, color: '#999', fontSize: 12 }}>确认前先解析，格式错误的行不会保存</span>
        </div>
        {batchPreview.length > 0 && (
          <Table
            size="small" style={{ marginTop: 8 }} rowKey="line" pagination={false}
            dataSource={batchPreview}
            columns={[
              { title: '行', dataIndex: 'line', width: 50 },
              { title: '客户代号', dataIndex: 'code', width: 140, render: (v: string, r: any) => r.error ? <span style={{ color: '#ff4d4f' }}>{v || '—'}</span> : v },
              { title: '报价', dataIndex: 'quoted', width: 90, render: (v: number | null) => v == null ? '' : v },
              { title: '实际支出', dataIndex: 'actual', width: 90, render: (v: number | null) => v == null ? '' : v },
              {
                title: '状态', key: 'st', width: 200,
                render: (_: any, r: any) => r.error
                  ? <Tag color="red">{r.error}</Tag>
                  : r.isNew ? <Tag color="orange">新客户（自动创建）</Tag> : <Tag color="green">已有客户</Tag>,
              },
            ]}
          />
        )}
      </Modal>
    </div>
  );
}
