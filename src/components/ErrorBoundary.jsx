import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            maxWidth: 560,
            margin: '72px auto',
            padding: '28px 30px',
            background: '#fff',
            border: '1px solid #e6e0d6',
            borderRadius: 14,
            boxShadow: '0 8px 24px rgba(25, 24, 22, 0.06)',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            color: '#191816',
          }}
        >
          <h1 style={{ fontSize: 22, marginBottom: 10 }}>Something went wrong loading Athenaeum</h1>
          <p style={{ color: '#615c55', marginBottom: 14, lineHeight: 1.6 }}>
            {this.state.error?.message || 'An unexpected rendering error occurred.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: '9px 16px',
              borderRadius: 8,
              border: 'none',
              background: '#1e5645',
              color: '#fff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reload App
          </button>
        </div>
      )
    }

    return this.props.children
  }
}
