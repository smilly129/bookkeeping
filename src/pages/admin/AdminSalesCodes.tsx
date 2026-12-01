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

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}>🏷️ 业务代号</h2>
        <Space>
          <Input placeholder="业务员名字，如：LXD" value={newName} onChange={(e) => setNewName(e.target.value)} style={{ width: 180 }} />
          <Input placeholder="代号，逗号分开，如：LXD 或 ZQ,HZQ" value={newCodes} onChange={(e) => setNewCodes(e.target.value)} style={{ width: 220 }} />
          <Button type="primary" icon={<PlusOutlined />} onClick={addSp}>新增业务员</Button>
        </Space>
      </div>

      <div style={{ marginBottom: 12, color: '#888', fontSize: 13 }}>
        💡 代号的作用：客户代号以某个代号开头（如 LXD6944、HZQ0334），新增客户时会自动挂到对应的业务员名下；采购管理总览和导出也按这个业务员分组。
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
