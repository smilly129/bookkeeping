import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import App from './App';
import './index.css';

// 错误边界：页面报错时显示错误信息而不是白屏
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, color: '#ff4d4f', fontSize: 14, lineHeight: 1.8 }}>
          <h2>页面出错了</h2>
          <p>请把下面的红色错误信息发给开发者：</p>
          <pre style={{ background: '#fff1f0', padding: 12, borderRadius: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
            {String(this.state.error && (this.state.error.stack || this.state.error.message))}
          </pre>
          <button onClick={() => { this.setState({ error: null }); }} style={{ padding: '6px 16px', cursor: 'pointer' }}>重试</button>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <HashRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </HashRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
