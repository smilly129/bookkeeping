import { useState } from 'react';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { Layout, Menu, Button, theme } from 'antd';
import {
  DashboardOutlined, TableOutlined, CheckCircleOutlined,
  WalletOutlined, BarChartOutlined, UserOutlined,
  MenuFoldOutlined, MenuUnfoldOutlined, LogoutOutlined,
  ShopOutlined, ShoppingCartOutlined, AuditOutlined,
  PieChartOutlined, TeamOutlined,
} from '@ant-design/icons';
import { useAuth } from '../../hooks/useAuth';
import AdminDashboard from './AdminDashboard';
import AdminRecords from './AdminRecords';
import AdminReconcile from './AdminReconcile';
import AdminAccounts from './AdminAccounts';
import AdminReports from './AdminReports';
import AdminUsers from './AdminUsers';
import AdminSalesManage from './AdminSalesManage';
import AdminPurchases from './AdminPurchases';
import AdminCustomerBalances from './AdminCustomerBalances';
import AdminAssets from './AdminAssets';
import AdminProcurementReconcile from './AdminProcurementReconcile';
import AdminSalesCodes from './AdminSalesCodes';

const { Header, Sider, Content } = Layout;

// 大框架精简：只留 数据表格 + 业务管理(采购管理/业务代号)
const menuItems = [
  { key: '/records', icon: <TableOutlined />, label: '数据表格' },
  { type: 'divider' as const },
  {
    key: 'sales-group',
    icon: <ShopOutlined />,
    label: '业务管理',
    children: [
      { key: '/sales/purchases', icon: <ShoppingCartOutlined />, label: '采购管理' },
      { key: '/sales/codes', icon: <TeamOutlined />, label: '业务代号' },
    ],
  },
  // 以下页面已隐藏（代码保留，需要时恢复）
  // { key: '/', icon: <DashboardOutlined />, label: '总览' },
  // { key: '/reconcile', icon: <CheckCircleOutlined />, label: '对账管理' },
  // { key: '/accounts', icon: <WalletOutlined />, label: '账户总表' },
  // { key: '/reports', icon: <BarChartOutlined />, label: '汇总报表' },
  // { key: '/sales/procurement-reconcile', icon: <CheckCircleOutlined />, label: '采购账户对账' },
  // { key: '/sales/customer-balances', icon: <AuditOutlined />, label: '客户对账' },
  // { key: '/sales/assets', icon: <PieChartOutlined />, label: '资产总表' },
  // { key: '/sales/manage', icon: <TeamOutlined />, label: '业务员/客户' },
  // { key: '/users', icon: <UserOutlined />, label: '用户管理' },
];

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const { token } = theme.useToken();

  if (user?.role !== 'admin') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <div style={{ textAlign: 'center' }}>
          <h2>无权限访问</h2>
          <p>仅管理员可查看后台</p>
          <Button type="primary" onClick={() => { logout(); navigate('/login'); }}>返回登录</Button>
        </div>
      </div>
    );
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        trigger={null}
        collapsible
        collapsed={collapsed}
        breakpoint="lg"
        style={{ background: token.colorBgContainer }}
      >
        <div style={{
          height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center',
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
        }}>
          <span style={{ fontSize: collapsed ? 18 : 20, fontWeight: 700, color: token.colorPrimary }}>
            📒 {!collapsed && '随手记后台'}
          </span>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[location.pathname]}
          items={menuItems}
          onClick={({ key, domEvent }) => {
            domEvent.preventDefault();
            navigate(key);
          }}
          style={{ borderRight: 0 }}
        />
      </Sider>

      <Layout>
        <Header style={{
          padding: '0 24px', background: token.colorBgContainer,
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
        }}>
          <Button
            type="text"
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => setCollapsed(!collapsed)}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span>{user?.name} (管理员)</span>
            <Button
              type="text"
              icon={<LogoutOutlined />}
              onClick={() => { logout(); navigate('/login'); }}
            >
              退出
            </Button>
          </div>
        </Header>

        <Content style={{ margin: 16, padding: 24, background: token.colorBgContainer, borderRadius: 8, overflow: 'auto' }}>
          <Routes>
            <Route path="/" element={<AdminDashboard />} />
            <Route path="/records" element={<AdminRecords />} />
            <Route path="/reconcile" element={<AdminReconcile />} />
            <Route path="/accounts" element={<AdminAccounts />} />
            <Route path="/reports" element={<AdminReports />} />
            <Route path="/users" element={<AdminUsers />} />
            <Route path="/sales/manage" element={<AdminSalesManage />} />
            <Route path="/sales/purchases" element={<AdminPurchases />} />
            <Route path="/sales/codes" element={<AdminSalesCodes />} />
            <Route path="/sales/procurement-reconcile" element={<AdminProcurementReconcile />} />
            <Route path="/sales/customer-balances" element={<AdminCustomerBalances />} />
            <Route path="/sales/assets" element={<AdminAssets />} />
          </Routes>
        </Content>
      </Layout>
    </Layout>
  );
}
