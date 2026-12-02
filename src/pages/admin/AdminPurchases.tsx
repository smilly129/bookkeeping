import { useState, useEffect } from 'react';
import {
  Table, Button, Select, Space, Tag, Modal, Form, InputNumber, Input, DatePicker, message, Popconfirm,
} from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined, ExportOutlined } from '@ant-design/icons';
import { supabase, type Customer, type Salesperson, type PurchaseSummary, CURRENCIES, PURCHASE_STATUSES } from '../../lib/supabase';
import dayjs from 'dayjs';
import ExcelJS from 'exceljs';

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
  const [exchangeRows, setExchangeRows] = useState<any[]>([]);
  const [exportRows, setExportRows] = useState<any[]>([]); // 当月全部（未按业务员/客户筛选），导出用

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
    // 全部采购单 + 全部已关联流水（用于判断采购单是否已有流水）
    const [{ data: raw }, { data: allLinked }] = await Promise.all([
      supabase.from('purchase_summary').select('*'),
      supabase.from('transactions').select('id, transaction_date, purchase_id').not('purchase_id', 'is', null).eq('is_deleted', false),
    ]);
    const purchases = (raw || []) as PurchaseSummary[];
    setData(purchases);
    const linkedMap = new Map<string, string[]>();
    (allLinked || []).forEach((t: any) => {
      if (!linkedMap.has(t.purchase_id)) linkedMap.set(t.purchase_id, []);
      linkedMap.get(t.purchase_id)!.push(t.transaction_date);
    });
    const purchaseMap = new Map(purchases.map(p => [p.id, p]));
    // 业务员/客户没加载完时先补拉一次，避免首屏分组错乱
    let spList = salespersons, custList = customers;
    if (custList.length === 0 || spList.length === 0) {
      const [spRes, custRes] = await Promise.all([
        supabase.from('salespersons').select('*').order('name'),
        supabase.from('customers').select('*').order('code'),
      ]);
      if (spRes.data) { spList = spRes.data as Salesperson[]; setSalespersons(spList); }
      if (custRes.data) { custList = custRes.data as Customer[]; setCustomers(custList); }
    }
    const custMap = new Map(custList.map(c => [c.id, c]));
    const spMap = new Map(spList.map(s => [s.id, s.name]));

    // 当月流水：业务类型是采购/换汇的（与采购单创建时间无关；买美金这类不算）
    // 注意月末不能用写死的31号（11月只有30天），用真实月末日期
    const month = filterMonth || dayjs().format('YYYY-MM');
    const monthEnd = dayjs(`${month}-01`).endOf('month').format('YYYY-MM-DD');
    const { data: monthTxs } = await supabase.from('transactions').select(`
      *, from_acc:from_account_id(name), to_acc:to_account_id(name)
    `).in('business_type', ['purchase', 'exchange'])
      .gte('transaction_date', `${month}-01`)
      .lte('transaction_date', monthEnd)
      .eq('is_deleted', false)
      .order('transaction_date', { ascending: true })
      .order('transaction_time', { ascending: true });

    const flowRows: any[] = [];
    const exchRows: any[] = [];
    (monthTxs || []).forEach((t: any) => {
      const fromAcc = t.from_acc?.name || '';
      const toAcc = t.to_acc?.name || '';
      const isPublic = fromAcc === '公账' || toAcc === '公账';
      const isExchange = t.business_type === 'exchange';
      if (isExchange) {
        exchRows.push({ ...t, from_acc_name: fromAcc, to_acc_name: toAcc, is_public: isPublic });
        return;
      }
      const cust = t.customer_id ? custMap.get(t.customer_id) : undefined;
      flowRows.push({
        _rowKind: 'flow',
        tx_id: t.id,
        tx_date: t.transaction_date,
        tx_time: t.transaction_time || '',
        customer_id: t.customer_id || '',
        customer_code: cust?.code || '—',
        salesperson_id: cust?.salesperson_id || '',
        salesperson_name: spMap.get(cust?.salesperson_id || '') || '—',
        currency: t.currency, amount: t.amount, exchange_rate: t.exchange_rate,
        theoretical_cost: t.theoretical_cost, notes: '',
        is_public: isPublic,
        purchase_id: t.purchase_id || '',
        quoted_price: undefined, actual_cost: undefined, profit: undefined,
        shortfall: undefined, status: undefined, customer_deposit: undefined,
        _showPrice: false,
        _purchase: t.purchase_id ? (purchaseMap.get(t.purchase_id) || null) : null,
      });
    });

    // 匹配上的：采购数据并进流水同一行（每个采购单只在第一行显示报价/利润；备注用采购单备注，不用流水备注）
    const purchaseSeen = new Set<string>();
    flowRows.forEach(r => {
      const p = r._purchase;
      if (!p) return;
      r.notes = p.notes || '';
      if (!purchaseSeen.has(p.id)) {
        purchaseSeen.add(p.id);
        r._showPrice = true;
        r.quoted_price = p.quoted_price; r.actual_cost = p.actual_cost;
        r.profit = p.profit; r.shortfall = p.shortfall;
        r.status = p.status; r.customer_deposit = p.customer_deposit;
      }
    });

    // 匹配不上的采购数据：无任何关联流水的采购单，只有当该客户当月有流水时，才排在其流水下面
    const monthCustIds = new Set(flowRows.map(r => r.customer_id).filter(Boolean));
    purchases.filter(p => !(linkedMap.get(p.id) || []).length && monthCustIds.has(p.customer_id)).forEach(p => {
      const cust = custMap.get(p.customer_id);
      // 业务员以客户当前归属为准（客户可能被按代号重新归属过）
      const spId = cust?.salesperson_id || p.salesperson_id;
      flowRows.push({
        _rowKind: 'purchase',
        tx_id: '', tx_date: '', tx_time: '',
        customer_id: p.customer_id,
        customer_code: cust?.code || '—',
        salesperson_id: spId,
        salesperson_name: spMap.get(spId) || '—',
        currency: '', amount: null, exchange_rate: null, theoretical_cost: null,
        notes: p.notes || '',
        is_public: false,
        purchase_id: p.id,
        quoted_price: p.quoted_price, actual_cost: p.actual_cost, profit: p.profit,
        shortfall: p.shortfall, status: p.status, customer_deposit: p.customer_deposit,
        _showPrice: true,
        _purchase: p,
      });
    });

    // 排序：业务员 → 客户(按首笔流水时间) → 流水时间；采购数据行排在该客户流水下面
    const firstFlow = new Map<string, string>();
    flowRows.forEach(r => {
      if (!r.tx_date) return;
      const key = r.customer_id;
      const cur = r.tx_date + ' ' + r.tx_time;
      if (!firstFlow.has(key) || cur < firstFlow.get(key)!) firstFlow.set(key, cur);
    });
    flowRows.sort((a, b) => {
      if (a.salesperson_id !== b.salesperson_id) {
        return (spMap.get(a.salesperson_id) || '').localeCompare(spMap.get(b.salesperson_id) || '');
      }
      if (a.customer_id !== b.customer_id) {
        const fa = firstFlow.get(a.customer_id) || '9999';
        const fb = firstFlow.get(b.customer_id) || '9999';
        if (fa !== fb) return fa < fb ? -1 : 1;
        return (a.customer_code || '').localeCompare(b.customer_code || '');
      }
      if (a._rowKind !== b._rowKind) return a._rowKind === 'flow' ? -1 : 1;
      if (a.tx_date !== b.tx_date) return a.tx_date < b.tx_date ? -1 : 1;
      if (a.tx_time !== b.tx_time) return a.tx_time < b.tx_time ? -1 : 1;
      return (a.notes || '').localeCompare(b.notes || '');
    });

    setExportRows(flowRows);
    setExchangeRows(exchRows);

    // 筛选（业务员/客户/状态）
    let filtered = flowRows;
    if (filterSp) filtered = filtered.filter(r => r.salesperson_id === filterSp);
    if (filterCust) filtered = filtered.filter(r => r.customer_id === filterCust);
    if (filterStatus) filtered = filtered.filter(r => r._rowKind === 'purchase'
      ? (r.status || '') === filterStatus
      : (r.status ? r.status === filterStatus : filterStatus === 'in_progress'));
    setCombinedRows(filtered);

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

  // 按客户代号前缀匹配业务员（业务代号，如 lxd → lxd6944/lxd4010/lxd2535），取前缀最长的一个
  const findSpByCode = (code: string) => {
    const c = (code || '').toUpperCase();
    let best: Salesperson | null = null;
    let bestLen = 0;
    salespersons.forEach(sp => {
      (sp.codes || '').split(/[,，\s]+/).filter(Boolean).forEach(k => {
        const ku = k.toUpperCase();
        if (c.startsWith(ku) && ku.length > bestLen) { best = sp; bestLen = ku.length; }
      });
    });
    return best;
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

  // 客户整体分配：单笔对不上但总数对得上（差1元内）时，按时间顺序把流水分配给采购单
  const autoAllocateCustomer = async (custId: string): Promise<{ linked: number; purchases: number } | null> => {
    const [{ data: txs }, { data: ps }] = await Promise.all([
      supabase.from('transactions').select('id, transaction_date, theoretical_cost, amount')
        .eq('customer_id', custId).eq('business_type', 'purchase').eq('is_deleted', false)
        .is('purchase_id', null).order('transaction_date', { ascending: true }),
      supabase.from('purchase_summary').select('id, quoted_price, shortfall, created_at')
        .eq('customer_id', custId).eq('status', 'in_progress').order('created_at', { ascending: true }),
    ]);
    const unlinked = (txs || []).filter((t: any) => (t.theoretical_cost || t.amount || 0) > 0);
    const pending = (ps || []).filter((p: any) => p.shortfall > 1 && p.quoted_price > 0);
    if (unlinked.length === 0 || pending.length === 0) return null;
    const txSum = unlinked.reduce((s, t) => s + (t.theoretical_cost || t.amount || 0), 0);
    const qSum = pending.reduce((s, p) => s + p.quoted_price, 0);
    if (Math.abs(txSum - qSum) > 1) return null; // 总数对不上，不分配

    // 按累计流水对累计报价切分：流水顺序分配，单张差出来的记存款/待补
    const alloc = new Map<string, string[]>();
    let qIdx = 0;
    let cumQ = pending[0].quoted_price;
    let cumT = 0;
    unlinked.forEach((t: any) => {
      const c = t.theoretical_cost || t.amount || 0;
      cumT += c;
      const pId = pending[Math.min(qIdx, pending.length - 1)].id;
      if (!alloc.has(pId)) alloc.set(pId, []);
      alloc.get(pId)!.push(t.id);
      // 累计流水达到当前累计报价（容差1元）且后面还有单 → 切到下一张
      while (qIdx < pending.length - 1 && cumT >= cumQ - 1) {
        qIdx++;
        cumQ += pending[qIdx].quoted_price;
      }
    });
    let linked = 0;
    for (const [pId, ids] of alloc) {
      for (const id of ids) {
        await supabase.from('transactions').update({ purchase_id: pId }).eq('id', id);
        linked++;
      }
    }
    return { linked, purchases: alloc.size };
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
    // 单笔对不上：试试客户整体分配（打款总数≈报价总数时按顺序分配，单张差额记存款/待补）
    const allocRes = await autoAllocateCustomer(custId);
    if (allocRes) {
      return { kind: 'success', text: `总数对上，已自动分配：${allocRes.linked} 笔流水关联到 ${allocRes.purchases} 张采购单（单张差额自动记存款/待补）`, count: allocRes.linked };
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

    // 查找或自动创建客户（代号前缀优先归属业务员）
    const { custId, salespersonId } = await ensureCustomer(code, findSpByCode(code)?.id || salespersons[0]?.id || '');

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
    const custCache = new Map<string, { custId: string; created: boolean; spId: string }>();
    for (const r of valid) {
      try {
        let entry = custCache.get(r.code);
        if (!entry) {
          const rowSp = findSpByCode(r.code)?.id || spId; // 代号前缀优先归属业务员
          const res = await ensureCustomer(r.code, rowSp);
          entry = { custId: res.custId, created: res.created, spId: res.salespersonId };
          custCache.set(r.code, entry);
        }
        if (entry.created) newCust++;
        const { data: inserted, error: insertErr } = await supabase.from('purchases').insert({
          customer_id: entry.custId,
          salesperson_id: entry.spId,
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

  const handleExport = async () => {
    // 按业务员分块：块内按 客户代号→打款时间
    const groups: { spName: string; rows: any[] }[] = [];
    exportRows.forEach(r => {
      let g = groups.find(x => x.spName === r.salesperson_name);
      if (!g) { g = { spName: r.salesperson_name, rows: [] }; groups.push(g); }
      g.rows.push(r);
    });

    const wb = new ExcelJS.Workbook();
    const thin: any = { style: 'thin', color: { argb: 'FFBFBFBF' } };
    const borderAll = { top: thin, bottom: thin, left: thin, right: thin };
    const fmtNum = (v: number | null | undefined) => v == null ? '' : Math.round(v * 100) / 100;

    // ===== Sheet1 采购汇总 =====
    const ws1 = wb.addWorksheet('采购汇总');
    ws1.addRow(['业务员', '客户代号', '日期', '时间', '币种', '金额', '理论成本', '报价', '实际支出', '利润', '状态', '备注', '公户']);
    let r1 = 1;
    const totals = { cost: 0, quoted: 0, actual: 0, profit: 0 };
    groups.forEach(g => {
      // 业务员标题行
      const spIdx = ++r1;
      ws1.addRow([`业务员：${g.spName}`, '', '', '', '', '', '', '', '', '', '', '', '']);
      ws1.mergeCells(spIdx, 1, spIdx, 13);
      // 客户分组
      let custKey = '';
      let cust = { cost: 0, quoted: 0, actual: 0, profit: 0, count: 0 };
      const sp = { cost: 0, quoted: 0, actual: 0, profit: 0 };
      const flushCust = () => {
        if (cust.count === 0) return;
        const idx = ++r1;
        ws1.addRow([`  客户小计：${custKey}`, '', '', '', '', '', fmtNum(cust.cost), fmtNum(cust.quoted), fmtNum(cust.actual), fmtNum(cust.profit), `${cust.count}笔`, '', '']);
        sp.cost += cust.cost; sp.quoted += cust.quoted; sp.actual += cust.actual; sp.profit += cust.profit;
        cust = { cost: 0, quoted: 0, actual: 0, profit: 0, count: 0 };
      };
      g.rows.forEach(r => {
        if (r.customer_code !== custKey) { flushCust(); custKey = r.customer_code; }
        r1++;
        const status = r._rowKind === 'purchase'
          ? (r.shortfall > 1 ? `待补${Math.round(r.shortfall * 100) / 100}` : '未打款')
          : r._purchase ? (r.shortfall <= 1 ? '已匹配' : `待补${Math.round(r.shortfall * 100) / 100}`) : '未匹配';
        ws1.addRow([
          r.salesperson_name, r.customer_code, r.tx_date ? dayjs(r.tx_date).format('MM-DD') : '',
          r.tx_time || '', r.currency || '', fmtNum(r.amount), fmtNum(r.theoretical_cost),
          r._showPrice ? fmtNum(r.quoted_price) : '', r._showPrice ? fmtNum(r.actual_cost) : '',
          r._showPrice ? fmtNum(r.profit) : '', status, r.notes || '', r.is_public ? '公户' : '',
        ]);
        cust.count++;
        cust.cost += r.theoretical_cost || 0;
        if (r._showPrice) { cust.quoted += r.quoted_price || 0; cust.actual += r.actual_cost || 0; cust.profit += r.profit || 0; }
      });
      flushCust();
      const spIdx2 = ++r1;
      ws1.addRow([`  业务员小计：${g.spName}`, '', '', '', '', '', fmtNum(sp.cost), fmtNum(sp.quoted), fmtNum(sp.actual), fmtNum(sp.profit), '', '', '']);
      totals.cost += sp.cost; totals.quoted += sp.quoted; totals.actual += sp.actual; totals.profit += sp.profit;
    });
    const gtIdx = ++r1;
    ws1.addRow(['全部合计', '', '', '', '', '', fmtNum(totals.cost), fmtNum(totals.quoted), fmtNum(totals.actual), fmtNum(totals.profit), '', '', '']);

    // 样式
    const styleSheet1 = () => {
      ws1.getColumn(1).width = 18;
      for (let c = 2; c <= 13; c++) ws1.getColumn(c).width = c <= 4 ? 10 : 12;
      ws1.getColumn(12).width = 24;
      for (let r = 1; r <= r1; r++) {
        const row = ws1.getRow(r);
        row.eachCell(cell => {
          cell.border = borderAll;
          cell.font = { size: 12 };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        });
        if (r === 1) {
          row.eachCell(cell => {
            cell.font = { bold: true, size: 12 };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
          });
        }
      }
      const boldFill = (r: number) => {
        const row = ws1.getRow(r);
        row.eachCell(cell => {
          cell.font = { bold: true, size: 12 };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
        });
      };
      // 业务员标题/小计/合计行加粗
      for (let r = 2; r <= r1; r++) {
        const v = ws1.getCell(r, 1).value;
        if (typeof v === 'string' && (v.startsWith('业务员') || v.startsWith('  业务员小计') || v === '全部合计' || v.startsWith('  客户小计'))) {
          if (v.startsWith('业务员：') || v.startsWith('  业务员小计') || v === '全部合计') boldFill(r);
          else row_bold(r);
        }
      }
      function row_bold(r: number) {
        ws1.getRow(r).eachCell(cell => { cell.font = { bold: true, size: 12 }; });
      }
    };
    styleSheet1();

    // ===== Sheet2 换汇汇总 =====
    const ws2 = wb.addWorksheet('换汇汇总');
    ws2.addRow(['日期', '时间', '出账户', '入账户', '汇率', '出金额', '入金额', '理论成本', '备注', '公户']);
    let usdTotal = 0, rubTotal = 0;
    exchangeRows.forEach(t => {
      const fromCur = t.from_currency || '';
      const toCur = t.to_currency || '';
      if (fromCur === 'RUB') rubTotal += (t.from_amount || 0);
      if (toCur === 'USD') usdTotal += (t.to_amount || 0);
      ws2.addRow([
        dayjs(t.transaction_date).format('MM-DD'), t.transaction_time || '',
        t.from_acc_name || '', t.to_acc_name || '', t.exchange_rate || '',
        `${t.from_amount || ''}${fromCur}`, `${t.to_amount || ''}${toCur}`,
        fmtNum(t.theoretical_cost), t.notes || '', t.is_public ? '公户' : '',
      ]);
    });
    ws2.addRow(['合计', '', '', '', '', `${rubTotal}卢布`, `${usdTotal}美金`, '', '', '']);
    for (let c = 1; c <= 10; c++) ws2.getColumn(c).width = c === 1 ? 8 : c >= 9 ? 22 : 14;
    for (let r = 1; r <= ws2.rowCount; r++) {
      const row = ws2.getRow(r);
      row.eachCell(cell => {
        cell.border = borderAll;
        cell.font = { size: 12 };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });
      if (r === 1) {
        row.eachCell(cell => {
          cell.font = { bold: true, size: 12 };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
        });
      }
      if (r === ws2.rowCount) {
        row.eachCell(cell => {
          cell.font = { bold: true, size: 12 };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
        });
      }
    }

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `采购管理_${filterMonth}_导出.xlsx`;
    a.click();
    message.success('导出成功');
  };

  // 采购总览列：以流水为基础，匹配的采购数据并在同一行；匹配不上的采购数据单独一行（流水列留空）
  const overviewColumns = [
    {
      title: '客户代号', dataIndex: 'customer_code', key: 'customer', width: 110,
      render: (c: string) => <Tag color="blue" style={{ fontWeight: 600 }}>{c}</Tag>,
    },
    { title: '币种', dataIndex: 'currency', key: 'currency', width: 60, render: (v: string) => v || '—' },
    { title: '金额', dataIndex: 'amount', key: 'amt', width: 95, render: (v: number) => v != null ? v.toLocaleString() : '—' },
    { title: '汇率', dataIndex: 'exchange_rate', key: 'rate', width: 65, render: (v: number) => v != null ? v : '—' },
    { title: '理论成本', dataIndex: 'theoretical_cost', key: 'tc', width: 100, render: (v: number) => v != null ? `${v.toLocaleString()} RMB` : '—' },
    {
      title: '报价', dataIndex: 'quoted_price', key: 'price', width: 90,
      render: (v: number, r: any) => r._showPrice ? (v != null ? v.toLocaleString() : '—') : '',
    },
    {
      title: '实际支出', dataIndex: 'actual_cost', key: 'cost', width: 90,
      render: (v: number, r: any) => r._showPrice ? (v != null ? v.toLocaleString() : '—') : '',
    },
    {
      title: '利润', dataIndex: 'profit', key: 'profit', width: 85,
      render: (v: number, r: any) => {
        if (!r._showPrice || v == null) return '';
        return <span style={{ fontWeight: 600, color: v >= 0 ? '#52c41a' : '#ff4d4f' }}>{v >= 0 ? '+' : ''}{v.toLocaleString()}</span>;
      },
    },
    {
      title: '存款', dataIndex: 'customer_deposit', key: 'deposit', width: 90,
      render: (v: number, r: any) => {
        if (!r._showPrice || !v) return '';
        return <span style={{ color: '#1677ff' }}>{v.toLocaleString()}</span>;
      },
    },
    {
      title: '备注', dataIndex: 'notes', key: 'notes', width: 180,
      render: (v: string, r: any) => r._purchase ? (
        <Input
          size="small"
          defaultValue={v || ''}
          placeholder="写备注"
          onBlur={async (e) => {
            const val = e.target.value.trim();
            if (val === (v || '')) return;
            await supabase.from('purchases').update({ notes: val || null, updated_at: new Date().toISOString() }).eq('id', r._purchase.id);
            message.success('备注已保存');
            loadData();
          }}
        />
      ) : '—',
    },
    {
      title: '公户', key: 'pub', width: 55,
      render: (_: any, r: any) => r.is_public ? <Tag color="gold">公户</Tag> : '',
    },
    {
      title: '状态', key: 'status', width: 130,
      render: (_: any, r: any) => {
        if (r._rowKind === 'purchase') {
          if (r.shortfall > 1) return <Tag color="red">待补{Math.round(r.shortfall * 100) / 100}</Tag>;
          return <Tag>未打款</Tag>;
        }
        if (!r._purchase) return <Tag>未匹配</Tag>;
        if (r.shortfall > 1) return <Tag color="red">待补{Math.round(r.shortfall * 100) / 100}</Tag>;
        return <Tag color="green">已匹配</Tag>;
      },
    },
    {
      title: '操作', key: 'actions', width: 90,
      render: (_: any, r: any) => r._rowKind === 'purchase' || r._purchase ? (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(r._purchase)} />
          <Popconfirm title="确定删除?" onConfirm={() => deleteRow(r._purchase.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ) : null,
    },
  ];

  // 换汇款项流水列
  const exchangeColumns = [
    {
      title: '时间', key: 'time', width: 110,
      render: (_: any, r: any) => `${dayjs(r.transaction_date).format('MM-DD')}${r.transaction_time ? ' ' + r.transaction_time : ''}`,
    },
    { title: '出账户', dataIndex: 'from_acc_name', key: 'from', width: 100, render: (v: string) => v || '—' },
    { title: '入账户', dataIndex: 'to_acc_name', key: 'to', width: 100, render: (v: string) => v || '—' },
    { title: '汇率', dataIndex: 'exchange_rate', key: 'rate', width: 70, render: (v: number) => v != null ? v : '—' },
    {
      title: '出金额', key: 'famt', width: 110,
      render: (_: any, r: any) => r.from_amount != null ? `${r.from_amount.toLocaleString()}${r.from_currency || ''}` : '—',
    },
    {
      title: '入金额', key: 'tamt', width: 110,
      render: (_: any, r: any) => r.to_amount != null ? `${r.to_amount.toLocaleString()}${r.to_currency || ''}` : '—',
    },
    { title: '理论成本', dataIndex: 'theoretical_cost', key: 'tc', width: 100, render: (v: number) => v != null ? `${v.toLocaleString()} RMB` : '—' },
    { title: '备注', dataIndex: 'notes', key: 'notes', ellipsis: true, render: (v: string) => v || '—' },
    {
      title: '公户', key: 'pub', width: 55,
      render: (_: any, r: any) => r.is_public ? <Tag color="gold">公户</Tag> : '',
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
          <Button icon={<ExportOutlined />} onClick={handleExport}>导出Excel</Button>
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

      {/* 板块1：采购总览（按业务员分组：同业务员的客户排一起，客户内按打款时间；匹配不上的采购数据在流水下面） */}
      <h3 style={{ marginBottom: 8 }}>📊 采购总览</h3>
      {(() => {
        const groups: { spId: string; spName: string; rows: any[] }[] = [];
        combinedRows.forEach(r => {
          let g = groups.find(x => x.spId === r.salesperson_id);
          if (!g) { g = { spId: r.salesperson_id, spName: r.salesperson_name, rows: [] }; groups.push(g); }
          g.rows.push(r);
        });
        if (groups.length === 0) {
          return <div style={{ color: '#999', marginBottom: 24 }}>当月暂无涉及采购的流水和采购单</div>;
        }
        return groups.map(g => (
          <div key={g.spId || 'none'} style={{ marginBottom: 24 }}>
            <h4 style={{ margin: '0 0 8px 0', color: '#1677ff' }}>👤 业务员：{g.spName}</h4>
            <Table
              columns={overviewColumns}
              dataSource={g.rows}
              rowKey={(r, i) => `${r._rowKind}-${r.tx_id || r.purchase_id || 'n'}-${i}`}
              loading={loading}
              scroll={{ x: 1400 }}
              pagination={false}
              size="small"
              expandable={{
                expandedRowRender: (r: any) => r._purchase ? (
                  <LinkedTransactions purchaseId={r._purchase.id} customerId={r.customer_id} />
                ) : null,
                rowExpandable: (r: any) => !!r._purchase,
              }}
            />
          </div>
        ));
      })()}

      {/* 板块2：换汇款项流水 */}
      <h3 style={{ marginBottom: 8 }}>💱 换汇款项流水</h3>
      <Table
        columns={exchangeColumns}
        dataSource={exchangeRows}
        rowKey="id"
        loading={loading}
        scroll={{ x: 1000 }}
        pagination={{ pageSize: 30 }}
        size="small"
        locale={{ emptyText: '当月暂无换汇流水' }}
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
