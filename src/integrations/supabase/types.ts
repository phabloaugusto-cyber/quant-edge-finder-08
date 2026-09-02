export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      alerts: {
        Row: {
          asset_id: string | null
          created_at: string
          id: string
          is_read: boolean
          kind: string
          message: string | null
          severity: string
          signal_id: string | null
          title: string
        }
        Insert: {
          asset_id?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          kind: string
          message?: string | null
          severity?: string
          signal_id?: string | null
          title: string
        }
        Update: {
          asset_id?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          kind?: string
          message?: string | null
          severity?: string
          signal_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "alerts_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          created_at: string
          currency: string
          id: string
          is_active: boolean
          market: string
          name: string | null
          provider_symbol: string | null
          sector: string | null
          symbol: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          currency?: string
          id?: string
          is_active?: boolean
          market?: string
          name?: string | null
          provider_symbol?: string | null
          sector?: string | null
          symbol: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          id?: string
          is_active?: boolean
          market?: string
          name?: string | null
          provider_symbol?: string | null
          sector?: string | null
          symbol?: string
          updated_at?: string
        }
        Relationships: []
      }
      backtest_results: {
        Row: {
          avg_loss: number | null
          avg_win: number | null
          backtest_id: string
          bucket_key: string | null
          bucket_type: string
          cumulative_return: number | null
          details: Json
          expectancy: number | null
          id: number
          max_drawdown: number | null
          max_loss: number | null
          max_loss_streak: number | null
          max_win: number | null
          max_win_streak: number | null
          occurrences: number
          payoff: number | null
          profit_factor: number | null
          sharpe: number | null
          sortino: number | null
          trades: number
          win_rate: number | null
        }
        Insert: {
          avg_loss?: number | null
          avg_win?: number | null
          backtest_id: string
          bucket_key?: string | null
          bucket_type?: string
          cumulative_return?: number | null
          details?: Json
          expectancy?: number | null
          id?: number
          max_drawdown?: number | null
          max_loss?: number | null
          max_loss_streak?: number | null
          max_win?: number | null
          max_win_streak?: number | null
          occurrences?: number
          payoff?: number | null
          profit_factor?: number | null
          sharpe?: number | null
          sortino?: number | null
          trades?: number
          win_rate?: number | null
        }
        Update: {
          avg_loss?: number | null
          avg_win?: number | null
          backtest_id?: string
          bucket_key?: string | null
          bucket_type?: string
          cumulative_return?: number | null
          details?: Json
          expectancy?: number | null
          id?: number
          max_drawdown?: number | null
          max_loss?: number | null
          max_loss_streak?: number | null
          max_win?: number | null
          max_win_streak?: number | null
          occurrences?: number
          payoff?: number | null
          profit_factor?: number | null
          sharpe?: number | null
          sortino?: number | null
          trades?: number
          win_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "backtest_results_backtest_id_fkey"
            columns: ["backtest_id"]
            isOneToOne: false
            referencedRelation: "backtests"
            referencedColumns: ["id"]
          },
        ]
      }
      backtests: {
        Row: {
          created_at: string
          engine_version: string
          id: string
          name: string
          params: Json
          period_end: string | null
          period_start: string | null
          sample_type: string
          setup_id: string | null
          status: string
        }
        Insert: {
          created_at?: string
          engine_version?: string
          id?: string
          name: string
          params?: Json
          period_end?: string | null
          period_start?: string | null
          sample_type?: string
          setup_id?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          engine_version?: string
          id?: string
          name?: string
          params?: Json
          period_end?: string | null
          period_start?: string | null
          sample_type?: string
          setup_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "backtests_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
      candles: {
        Row: {
          asset_id: string
          close: number
          created_at: string
          high: number
          id: number
          low: number
          open: number
          provider: string | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          volume: number
        }
        Insert: {
          asset_id: string
          close: number
          created_at?: string
          high: number
          id?: number
          low: number
          open: number
          provider?: string | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          volume?: number
        }
        Update: {
          asset_id?: string
          close?: number
          created_at?: string
          high?: number
          id?: number
          low?: number
          open?: number
          provider?: string | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
          ts?: string
          volume?: number
        }
        Relationships: [
          {
            foreignKeyName: "candles_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      data_providers: {
        Row: {
          base_url: string | null
          capabilities: Json
          code: string
          created_at: string
          id: string
          is_active: boolean
          last_error: string | null
          last_success_at: string | null
          name: string
          priority: number
          updated_at: string
        }
        Insert: {
          base_url?: string | null
          capabilities?: Json
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          last_error?: string | null
          last_success_at?: string | null
          name: string
          priority?: number
          updated_at?: string
        }
        Update: {
          base_url?: string | null
          capabilities?: Json
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          last_error?: string | null
          last_success_at?: string | null
          name?: string
          priority?: number
          updated_at?: string
        }
        Relationships: []
      }
      indicators: {
        Row: {
          asset_id: string
          created_at: string
          id: number
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          values: Json
        }
        Insert: {
          asset_id: string
          created_at?: string
          id?: number
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          values?: Json
        }
        Update: {
          asset_id?: string
          created_at?: string
          id?: number
          timeframe?: Database["public"]["Enums"]["timeframe"]
          ts?: string
          values?: Json
        }
        Relationships: [
          {
            foreignKeyName: "indicators_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      market_regimes: {
        Row: {
          asset_id: string | null
          confidence: number
          created_at: string
          details: Json
          id: number
          regime: Database["public"]["Enums"]["regime_type"]
          scope: string
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
        }
        Insert: {
          asset_id?: string | null
          confidence?: number
          created_at?: string
          details?: Json
          id?: number
          regime: Database["public"]["Enums"]["regime_type"]
          scope?: string
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts?: string
        }
        Update: {
          asset_id?: string | null
          confidence?: number
          created_at?: string
          details?: Json
          id?: number
          regime?: Database["public"]["Enums"]["regime_type"]
          scope?: string
          timeframe?: Database["public"]["Enums"]["timeframe"]
          ts?: string
        }
        Relationships: [
          {
            foreignKeyName: "market_regimes_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      paper_trades: {
        Row: {
          asset_id: string
          closed_at: string | null
          created_at: string
          direction: Database["public"]["Enums"]["trade_direction"]
          duration_minutes: number | null
          entry_price: number
          exit_price: number | null
          id: string
          mae: number | null
          mfe: number | null
          notes: string | null
          opened_at: string
          quantity: number
          result_amount: number | null
          result_pct: number | null
          risk_amount: number | null
          signal_id: string | null
          status: Database["public"]["Enums"]["trade_status"]
          stop_price: number | null
          target_price: number | null
          updated_at: string
        }
        Insert: {
          asset_id: string
          closed_at?: string | null
          created_at?: string
          direction: Database["public"]["Enums"]["trade_direction"]
          duration_minutes?: number | null
          entry_price: number
          exit_price?: number | null
          id?: string
          mae?: number | null
          mfe?: number | null
          notes?: string | null
          opened_at?: string
          quantity?: number
          result_amount?: number | null
          result_pct?: number | null
          risk_amount?: number | null
          signal_id?: string | null
          status?: Database["public"]["Enums"]["trade_status"]
          stop_price?: number | null
          target_price?: number | null
          updated_at?: string
        }
        Update: {
          asset_id?: string
          closed_at?: string | null
          created_at?: string
          direction?: Database["public"]["Enums"]["trade_direction"]
          duration_minutes?: number | null
          entry_price?: number
          exit_price?: number | null
          id?: string
          mae?: number | null
          mfe?: number | null
          notes?: string | null
          opened_at?: string
          quantity?: number
          result_amount?: number | null
          result_pct?: number | null
          risk_amount?: number | null
          signal_id?: string | null
          status?: Database["public"]["Enums"]["trade_status"]
          stop_price?: number | null
          target_price?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "paper_trades_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_trades_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      performance_metrics: {
        Row: {
          computed_at: string
          id: number
          metrics: Json
          period_end: string | null
          period_start: string | null
          scope: string
          scope_key: string | null
        }
        Insert: {
          computed_at?: string
          id?: number
          metrics?: Json
          period_end?: string | null
          period_start?: string | null
          scope?: string
          scope_key?: string | null
        }
        Update: {
          computed_at?: string
          id?: number
          metrics?: Json
          period_end?: string | null
          period_start?: string | null
          scope?: string
          scope_key?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      risk_analysis: {
        Row: {
          atr: number | null
          consecutive_losses: number
          correlation_exposure: number | null
          created_at: string
          decision: Database["public"]["Enums"]["gate_decision"]
          details: Json
          id: string
          liquidity_score: number | null
          reasons: string[]
          risk_reward: number | null
          signal_id: string
          stop_distance_pct: number | null
          strategy_drawdown: number | null
          target_distance_pct: number | null
          volatility: number | null
        }
        Insert: {
          atr?: number | null
          consecutive_losses?: number
          correlation_exposure?: number | null
          created_at?: string
          decision?: Database["public"]["Enums"]["gate_decision"]
          details?: Json
          id?: string
          liquidity_score?: number | null
          reasons?: string[]
          risk_reward?: number | null
          signal_id: string
          stop_distance_pct?: number | null
          strategy_drawdown?: number | null
          target_distance_pct?: number | null
          volatility?: number | null
        }
        Update: {
          atr?: number | null
          consecutive_losses?: number
          correlation_exposure?: number | null
          created_at?: string
          decision?: Database["public"]["Enums"]["gate_decision"]
          details?: Json
          id?: string
          liquidity_score?: number | null
          reasons?: string[]
          risk_reward?: number | null
          signal_id?: string
          stop_distance_pct?: number | null
          strategy_drawdown?: number | null
          target_distance_pct?: number | null
          volatility?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "risk_analysis_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      setups: {
        Row: {
          allowed_regimes: Database["public"]["Enums"]["regime_type"][]
          code: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          rules: Json
          strategy_id: string | null
          timeframes: Database["public"]["Enums"]["timeframe"][]
          updated_at: string
        }
        Insert: {
          allowed_regimes?: Database["public"]["Enums"]["regime_type"][]
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          rules?: Json
          strategy_id?: string | null
          timeframes?: Database["public"]["Enums"]["timeframe"][]
          updated_at?: string
        }
        Update: {
          allowed_regimes?: Database["public"]["Enums"]["regime_type"][]
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          rules?: Json
          strategy_id?: string | null
          timeframes?: Database["public"]["Enums"]["timeframe"][]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "setups_strategy_id_fkey"
            columns: ["strategy_id"]
            isOneToOne: false
            referencedRelation: "strategies"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_factors: {
        Row: {
          detail: string | null
          id: number
          kind: string
          label: string
          signal_id: string
        }
        Insert: {
          detail?: string | null
          id?: number
          kind: string
          label: string
          signal_id: string
        }
        Update: {
          detail?: string | null
          id?: number
          kind?: string
          label?: string
          signal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_factors_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_scores: {
        Row: {
          factor: string
          id: number
          score: number
          signal_id: string
          weight: number
        }
        Insert: {
          factor: string
          id?: number
          score: number
          signal_id: string
          weight?: number
        }
        Update: {
          factor?: string
          id?: number
          score?: number
          signal_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "signal_scores_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      signals: {
        Row: {
          asset_id: string
          classification: string
          confidence: number
          created_at: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          estimated_probability: number | null
          expected_value: number | null
          explanation: Json
          gate_reasons: string[]
          generated_at: string
          id: string
          indicators_snapshot: Json
          price: number
          regime: Database["public"]["Enums"]["regime_type"] | null
          risk_engine_decision: Database["public"]["Enums"]["gate_decision"]
          risk_gate_decision: Database["public"]["Enums"]["gate_decision"]
          risk_reward: number | null
          score: number
          setup_id: string | null
          stop_price: number | null
          target_price: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        Insert: {
          asset_id: string
          classification: string
          confidence?: number
          created_at?: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string
          estimated_probability?: number | null
          expected_value?: number | null
          explanation?: Json
          gate_reasons?: string[]
          generated_at?: string
          id?: string
          indicators_snapshot?: Json
          price: number
          regime?: Database["public"]["Enums"]["regime_type"] | null
          risk_engine_decision?: Database["public"]["Enums"]["gate_decision"]
          risk_gate_decision?: Database["public"]["Enums"]["gate_decision"]
          risk_reward?: number | null
          score: number
          setup_id?: string | null
          stop_price?: number | null
          target_price?: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        Update: {
          asset_id?: string
          classification?: string
          confidence?: number
          created_at?: string
          direction?: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string
          estimated_probability?: number | null
          expected_value?: number | null
          explanation?: Json
          gate_reasons?: string[]
          generated_at?: string
          id?: string
          indicators_snapshot?: Json
          price?: number
          regime?: Database["public"]["Enums"]["regime_type"] | null
          risk_engine_decision?: Database["public"]["Enums"]["gate_decision"]
          risk_gate_decision?: Database["public"]["Enums"]["gate_decision"]
          risk_reward?: number | null
          score?: number
          setup_id?: string | null
          stop_price?: number | null
          target_price?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
        }
        Relationships: [
          {
            foreignKeyName: "signals_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signals_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
      strategies: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      strategy_versions: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          notes: string | null
          rules: Json
          strategy_id: string
          version: string
          weights: Json
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          rules?: Json
          strategy_id: string
          version: string
          weights?: Json
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          rules?: Json
          strategy_id?: string
          version?: string
          weights?: Json
        }
        Relationships: [
          {
            foreignKeyName: "strategy_versions_strategy_id_fkey"
            columns: ["strategy_id"]
            isOneToOne: false
            referencedRelation: "strategies"
            referencedColumns: ["id"]
          },
        ]
      }
      system_logs: {
        Row: {
          context: Json
          created_at: string
          duration_ms: number | null
          id: number
          level: Database["public"]["Enums"]["log_level"]
          message: string
          source: string
        }
        Insert: {
          context?: Json
          created_at?: string
          duration_ms?: number | null
          id?: number
          level?: Database["public"]["Enums"]["log_level"]
          message: string
          source: string
        }
        Update: {
          context?: Json
          created_at?: string
          duration_ms?: number | null
          id?: number
          level?: Database["public"]["Enums"]["log_level"]
          message?: string
          source?: string
        }
        Relationships: []
      }
      system_settings: {
        Row: {
          category: string
          description: string | null
          key: string
          label: string | null
          updated_at: string
          updated_by: string | null
          value: Json
        }
        Insert: {
          category?: string
          description?: string | null
          key: string
          label?: string | null
          updated_at?: string
          updated_by?: string | null
          value: Json
        }
        Update: {
          category?: string
          description?: string | null
          key?: string
          label?: string | null
          updated_at?: string
          updated_by?: string | null
          value?: Json
        }
        Relationships: []
      }
      trade_results: {
        Row: {
          actual_move_pct: number | null
          details: Json
          evaluated_at: string
          hit_stop: boolean | null
          hit_target: boolean | null
          horizon_minutes: number | null
          id: number
          paper_trade_id: string | null
          signal_id: string | null
          was_correct: boolean | null
        }
        Insert: {
          actual_move_pct?: number | null
          details?: Json
          evaluated_at?: string
          hit_stop?: boolean | null
          hit_target?: boolean | null
          horizon_minutes?: number | null
          id?: number
          paper_trade_id?: string | null
          signal_id?: string | null
          was_correct?: boolean | null
        }
        Update: {
          actual_move_pct?: number | null
          details?: Json
          evaluated_at?: string
          hit_stop?: boolean | null
          hit_target?: boolean | null
          horizon_minutes?: number | null
          id?: number
          paper_trade_id?: string | null
          signal_id?: string | null
          was_correct?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "trade_results_paper_trade_id_fkey"
            columns: ["paper_trade_id"]
            isOneToOne: false
            referencedRelation: "paper_trades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_results_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: never; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "analyst" | "user"
      gate_decision: "approved" | "blocked" | "review"
      log_level: "debug" | "info" | "warn" | "error"
      regime_type:
        | "strong_uptrend"
        | "moderate_uptrend"
        | "strong_downtrend"
        | "moderate_downtrend"
        | "sideways"
        | "low_volatility"
        | "high_volatility"
        | "extreme_volatility"
        | "possible_reversal"
        | "undefined"
      timeframe: "5m" | "15m" | "1h" | "4h" | "1d"
      trade_direction: "long" | "short" | "none"
      trade_status: "open" | "closed" | "cancelled"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "analyst", "user"],
      gate_decision: ["approved", "blocked", "review"],
      log_level: ["debug", "info", "warn", "error"],
      regime_type: [
        "strong_uptrend",
        "moderate_uptrend",
        "strong_downtrend",
        "moderate_downtrend",
        "sideways",
        "low_volatility",
        "high_volatility",
        "extreme_volatility",
        "possible_reversal",
        "undefined",
      ],
      timeframe: ["5m", "15m", "1h", "4h", "1d"],
      trade_direction: ["long", "short", "none"],
      trade_status: ["open", "closed", "cancelled"],
    },
  },
} as const
