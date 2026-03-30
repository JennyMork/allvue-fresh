/**
 * ScopingContext — Focused State for Scoping Sessions
 *
 * Isolated from AppContext. Only writes to AppContext through the bridge
 * when the user explicitly commits a scope to a project.
 */

import { createContext, useContext, useReducer, useCallback, type ReactNode } from 'react'
import type {
  ScopingSession, ScopingMode, ClassifyTierOutput, EstimateEffortOutput,
  AssessRiskOutput, PlanTimelineOutput, ScopingChatMessage, ToolCallRecord,
  ClientProfile, ScopingSessionStatus, ScopingResult,
} from '@/types/scoping'
import { createScopingSession, createDefaultClientProfile } from '@/types/scoping'

// ═══ State ═══

interface ScopingState {
  session: ScopingSession
  isProcessing: boolean
  error: string | null
}

function createInitialState(projectId: string, mode: ScopingMode): ScopingState {
  return {
    session: createScopingSession(projectId, mode),
    isProcessing: false,
    error: null,
  }
}

// ═══ Actions ═══

type ScopingAction =
  | { type: 'SET_MODE'; mode: ScopingMode }
  | { type: 'UPDATE_CLIENT_PROFILE'; profile: Partial<ClientProfile> }
  | { type: 'SET_CLASSIFICATION'; result: ClassifyTierOutput }
  | { type: 'SET_ESTIMATE'; result: EstimateEffortOutput }
  | { type: 'SET_RISK'; result: AssessRiskOutput }
  | { type: 'SET_TIMELINE'; result: PlanTimelineOutput }
  | { type: 'SET_SCOPING_RESULT'; result: ScopingResult }
  | { type: 'UPDATE_SELECTED_PRODUCTS'; productIds: string[] }
  | { type: 'UPDATE_SELECTED_INTEGRATIONS'; integrationIds: string[] }
  | { type: 'ADD_MESSAGE'; message: ScopingChatMessage }
  | { type: 'ADD_TOOL_CALL'; record: ToolCallRecord }
  | { type: 'SET_PROCESSING'; value: boolean }
  | { type: 'SET_ERROR'; error: string | null }
  | { type: 'SET_STATUS'; status: ScopingSessionStatus }
  | { type: 'RESET_SESSION'; projectId: string; mode: ScopingMode }

function scopingReducer(state: ScopingState, action: ScopingAction): ScopingState {
  const now = new Date()

  switch (action.type) {
    case 'SET_MODE':
      return {
        ...state,
        session: { ...state.session, mode: action.mode, updatedAt: now },
      }

    case 'UPDATE_CLIENT_PROFILE':
      return {
        ...state,
        session: {
          ...state.session,
          clientProfile: { ...state.session.clientProfile, ...action.profile },
          updatedAt: now,
        },
      }

    case 'SET_CLASSIFICATION': {
      const session = { ...state.session, classification: action.result, updatedAt: now }
      if (session.classification && session.estimate && session.risk && session.timeline) {
        session.status = 'analyzed'
      }
      return { ...state, session }
    }

    case 'SET_ESTIMATE': {
      const session = { ...state.session, estimate: action.result, updatedAt: now }
      if (session.classification && session.estimate && session.risk && session.timeline) {
        session.status = 'analyzed'
      }
      return { ...state, session }
    }

    case 'SET_RISK': {
      const session = { ...state.session, risk: action.result, updatedAt: now }
      if (session.classification && session.estimate && session.risk && session.timeline) {
        session.status = 'analyzed'
      }
      return { ...state, session }
    }

    case 'SET_TIMELINE': {
      const session = { ...state.session, timeline: action.result, updatedAt: now }
      if (session.classification && session.estimate && session.risk && session.timeline) {
        session.status = 'analyzed'
      }
      return { ...state, session }
    }

    case 'SET_SCOPING_RESULT':
      return {
        ...state,
        session: { ...state.session, scopingResult: action.result, updatedAt: now },
      }

    case 'UPDATE_SELECTED_PRODUCTS':
      return {
        ...state,
        session: {
          ...state.session,
          clientProfile: { ...state.session.clientProfile, selectedProducts: action.productIds },
          updatedAt: now,
        },
      }

    case 'UPDATE_SELECTED_INTEGRATIONS':
      return {
        ...state,
        session: {
          ...state.session,
          clientProfile: { ...state.session.clientProfile, integrations: action.integrationIds },
          updatedAt: now,
        },
      }

    case 'ADD_MESSAGE':
      return {
        ...state,
        session: {
          ...state.session,
          messages: [...state.session.messages, action.message],
          updatedAt: now,
        },
      }

    case 'ADD_TOOL_CALL':
      return {
        ...state,
        session: {
          ...state.session,
          toolHistory: [...state.session.toolHistory, action.record],
          updatedAt: now,
        },
      }

    case 'SET_PROCESSING':
      return { ...state, isProcessing: action.value }

    case 'SET_ERROR':
      return { ...state, error: action.error }

    case 'SET_STATUS':
      return {
        ...state,
        session: { ...state.session, status: action.status, updatedAt: now },
      }

    case 'RESET_SESSION':
      return createInitialState(action.projectId, action.mode)

    default:
      return state
  }
}

// ═══ Context ═══

interface ScopingContextValue {
  state: ScopingState
  dispatch: React.Dispatch<ScopingAction>
  updateClientProfile: (profile: Partial<ClientProfile>) => void
  setClassification: (result: ClassifyTierOutput) => void
  setEstimate: (result: EstimateEffortOutput) => void
  setRisk: (result: AssessRiskOutput) => void
  setTimeline: (result: PlanTimelineOutput) => void
  setScopingResult: (result: ScopingResult) => void
  addMessage: (message: ScopingChatMessage) => void
  resetSession: (projectId: string, mode?: ScopingMode) => void
}

const ScopingCtx = createContext<ScopingContextValue | null>(null)

export function ScopingProvider({ children, projectId, mode = 'direct' }: {
  children: ReactNode
  projectId: string
  mode?: ScopingMode
}) {
  const [state, dispatch] = useReducer(scopingReducer, createInitialState(projectId, mode))

  const updateClientProfile = useCallback((profile: Partial<ClientProfile>) => {
    dispatch({ type: 'UPDATE_CLIENT_PROFILE', profile })
  }, [])

  const setClassification = useCallback((result: ClassifyTierOutput) => {
    dispatch({ type: 'SET_CLASSIFICATION', result })
  }, [])

  const setEstimate = useCallback((result: EstimateEffortOutput) => {
    dispatch({ type: 'SET_ESTIMATE', result })
  }, [])

  const setRisk = useCallback((result: AssessRiskOutput) => {
    dispatch({ type: 'SET_RISK', result })
  }, [])

  const setTimeline = useCallback((result: PlanTimelineOutput) => {
    dispatch({ type: 'SET_TIMELINE', result })
  }, [])

  const setScopingResult = useCallback((result: ScopingResult) => {
    dispatch({ type: 'SET_SCOPING_RESULT', result })
  }, [])

  const addMessage = useCallback((message: ScopingChatMessage) => {
    dispatch({ type: 'ADD_MESSAGE', message })
  }, [])

  const resetSession = useCallback((pid: string, m: ScopingMode = 'direct') => {
    dispatch({ type: 'RESET_SESSION', projectId: pid, mode: m })
  }, [])

  return (
    <ScopingCtx.Provider value={{
      state, dispatch,
      updateClientProfile, setClassification, setEstimate, setRisk, setTimeline,
      setScopingResult, addMessage, resetSession,
    }}>
      {children}
    </ScopingCtx.Provider>
  )
}

export function useScoping(): ScopingContextValue {
  const ctx = useContext(ScopingCtx)
  if (!ctx) throw new Error('useScoping must be used within ScopingProvider')
  return ctx
}
