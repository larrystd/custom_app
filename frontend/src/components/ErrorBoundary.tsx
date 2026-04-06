import { Component, ErrorInfo, ReactNode } from 'react'

interface Props {
  children: ReactNode
  fallback?: ReactNode
  label?: string
}

interface State {
  hasError: boolean
  message: string
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary${this.props.label ? ':' + this.props.label : ''}]`, error, info)
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback
      return (
        <div style={{
          background: '#fff3f3', border: '1px solid #ffcdd2',
          borderRadius: 12, padding: 20, color: '#c62828', fontSize: 13,
        }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>
            {this.props.label ? `${this.props.label} failed to load` : 'Something went wrong'}
          </div>
          <div style={{ opacity: 0.8, marginBottom: 12 }}>{this.state.message}</div>
          <button
            onClick={() => this.setState({ hasError: false, message: '' })}
            style={{
              padding: '4px 12px', borderRadius: 6, border: '1px solid #c62828',
              background: 'transparent', color: '#c62828', cursor: 'pointer', fontSize: 12,
            }}
          >
            Retry
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
