import { useState, useEffect } from 'react';
import { Table, Button, Input, Space, Tag, message, Popconfirm } from 'antd';
import { PlusOutlined, SaveOutlined, DeleteOutlined } from '@ant-design/icons';
import { supabase, type Salesperson, type Customer } from '../../lib/supabase';

// 业务代号：业务员名字 ↔ 客户代号前缀（如 业务员LXD 代号 LXD；另一个业务员 代号 ZQ,HZQ）
export default function AdminSalesCodes() {
  const [salespersons, setSalespersons] = useState<(Salesperson & { customerCount: number; customerCodes: string[] })[]>([]);
  const [loading, setLoading] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCodes, setNewCodes] = useState('');

  const load = async () => {
    setLoading(true);
    const [spRes, custRes] = await Promise.all([
      supabase.from('salespersons').select('*').order('name'),
      supabase.from('customers').select('*'),
    ]);
    const sps = (spRes.data || []) as Salesperson[];
    const custs = (custRes.data || []) as Customer[];
    setSalespersons(sps.map(sp => {
      const codes = custs.filter(c => c.salesperson_id === sp.id).map(c => c.code);
      return { ...sp, customerCount: codes.length, customerCodes: codes.slice(0, 8) };
    }));
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const saveSp = async (sp: Salesperson & { customerCount: number }) => {
    const codes = (sp.codes || '').split(/[,，\s]+/).map(s => s.trim().toUpperCase()).filter(Boolean).join(',');
    if (!sp.name.trim()) { message.error('请输入业务员名字'); return; }
    const { error } = await supabase.from('salespersons').update({
      name: sp.name.trim(),
      codes: codes || null,
    }).eq('id', sp.id);
    if (error) { message.error('保存失败: ' + error.message); return; }
    message.success('已保存');
    load();
  };

  const addSp = async () => {
    if (!newName.trim()) { message.error('请输入业务员名字'); return; }
    const codes = newCodes.split(/[,，\s]+/).map(s => s.trim().toUpperCase()).filter(Boolean).join(',');
    const { error } = await supabase.from('salespersons').insert({ name: newName.trim(), codes: codes || null });
    if (error) { message.error('新增失败: ' + error.message); return; }
    message.success('已新增');
    setNewName(''); setNewCodes('');
    load();
  };

  const deleteSp = async (id: string) => {
    const { error } = await supabase.from('salespersons').delete().eq('id', id);
    if (error) { message.error('删除失败: ' + error.message); return; }
    message.success('已删除');
    load();
  };

  // 按代号前缀把所有客户重新归属到对应业务员（前缀最长者优先）
  const reassignAll = async () => {
    const { data: custs } = await supabase.from('customers').select('id, code, salesperson_id');
    if (!custs || custs.length === 0) { message.info('暂无客户'); return; }
    const rules: { sp: Salesperson; key: string; len: number }[] = [];
    salespersons.forEach(sp => {
      (sp.codes || '').split(/[,，\s]+/).filter(Boolean).forEach(k => rules.push({ sp, key: k.toUpperCase(), len: k.length }));
    });
    let moved = 0;
    for (const c of custs) {
      const code = (c.code || '').toUpperCase();
      let best: { sp: Salesperson; len: number } | null = null;
      rules.forEach(r => { if (code.startsWith(r.key) && (!best || r.len > best.len)) best = { sp: r.sp, len: r.len }; });
      if (best && c.salesperson_id !== best.sp.id) {
        await supabase.from('customers').update({ salesperson_id: best.sp.id }).eq('id', c.id);
        // 该客户的采购单也同步归属
        await supabase.from('purchases').update({ salesperson_id: best.sp.id }).eq('customer_id', c.id);
        moved++;
      }
    }
    message.success(`按代号重新归属完成：调整了 ${moved} 个客户`);
    load();
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}>🏷️ 业务代号</h2>
        <Space>
          <Input placeholder="业务员名字，如：林晓丹" value={newName} onChange={(e) => setNewName(e.target.value)} style={{ width: 180 }} />
          <Input placeholder="代号前缀，逗号分开，如：lxd 或 zq,hzq" value={newCodes} onChange={(e) => setNewCodes(e.target.value)} style={{ width: 220 }} />
          <Button type="primary" icon={<PlusOutlined />} onClick={addSp}>新增业务员</Button>
          <Button onClick={reassignAll}>按代号重新归属全部客户</Button>
        </Space>
      </div>

      <div style={{ marginBottom: 12, color: '#888', fontSize: 13 }}>
        💡 代号是前缀：填 lxd 后，lxd6944、lxd4010、lxd2535 都会自动归到该业务员（不分大小写）。新增客户时自动归属；已存在的旧客户点「按代号重新归属全部客户」一键调整。采购管理总览和导出按这个业务员分组。
      </div>

      <Table
        rowKey="id"
        loading={loading}
        dataSource={salespersons}
        pagination={false}
        size="small"
        columns={[
          {
            title: '业务员名字', key: 'name', width: 200,
            render: (_: any, r: any) => (
              <Input value={r.name} onChange={(e) => setSalespersons(prev => prev.map(x => x.id === r.id ? { ...x, name: e.target.value } : x))} />
            ),
          },
          {
            title: '对应代号（逗号分开）', key: 'codes', width: 260,
            render: (_: any, r: any) => (
              <Input
                placeholder="如：ZQ,HZQ"
                value={r.codes || ''}
                onChange={(e) => setSalespersons(prev => prev.map(x => x.id === r.id ? { ...x, codes: e.target.value } : x))}
              />
            ),
          },
          {
            title: '名下客户', key: 'custs', width: 120,
            render: (_: any, r: any) => <Tag color="blue">{r.customerCount} 个</Tag>,
          },
          {
            title: '客户代号示例', key: 'codesEx', ellipsis: true,
            render: (_: any, r: any) => r.customerCodes.length ? r.customerCodes.join('、') : '—',
          },
          {
            title: '操作', key: 'act', width: 150,
            render: (_: any, r: any) => (
              <Space>
                <Button size="small" type="primary" icon={<SaveOutlined />} onClick={() => saveSp(r)}>保存</Button>
                <Popconfirm title={`确定删除业务员「${r.name}」？`} onConfirm={() => deleteSp(r.id)}>
                  <Button size="small" danger icon={<DeleteOutlined />} />
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
    </div>
  );
}
