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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      finance_settings: {
        Row: {
          data: NonNullable<Json>
          owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          data?: NonNullable<Json>
          owner_id: string
          updated_at?: string
        }
        Update: {
          data?: NonNullable<Json>
          owner_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      legacy_finance_accounts: {
        Row: {
          email: string
          linked_at: string | null
          mapped_user_id: string | null
          original_id: string
          profile: NonNullable<Json>
          workspace: Json | null
        }
        ComputedFields: never
        Insert: {
          email: string
          linked_at?: string | null
          mapped_user_id?: string | null
          original_id: string
          profile?: NonNullable<Json>
          workspace?: Json | null
        }
        Update: {
          email?: string
          linked_at?: string | null
          mapped_user_id?: string | null
          original_id?: string
          profile?: NonNullable<Json>
          workspace?: Json | null
        }
        Relationships: []
      }
      morar_bem_units: {
        Row: {
          data: NonNullable<Json>
          id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          id: string
          owner_id: string
        }
        Update: {
          data?: NonNullable<Json>
          id?: string
          owner_id?: string
        }
        Relationships: []
      }
      poligonais: {
        Row: {
          data: NonNullable<Json>
          id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          id: string
          owner_id: string
        }
        Update: {
          data?: NonNullable<Json>
          id?: string
          owner_id?: string
        }
        Relationships: []
      }
      selos_records: {
        Row: {
          data: NonNullable<Json>
          id: string
          owner_id: string
          position: number
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          id: string
          owner_id: string
          position: number
        }
        Update: {
          data?: NonNullable<Json>
          id?: string
          owner_id?: string
          position?: number
        }
        Relationships: []
      }
      sinapi_prices: {
        Row: {
          code: string
          data: NonNullable<Json>
          owner_id: string
          scope: string
        }
        ComputedFields: never
        Insert: {
          code: string
          data: NonNullable<Json>
          owner_id: string
          scope: string
        }
        Update: {
          code?: string
          data?: NonNullable<Json>
          owner_id?: string
          scope?: string
        }
        Relationships: []
      }
      wc_surveys: {
        Row: {
          data: NonNullable<Json>
          id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          id: string
          owner_id: string
        }
        Update: {
          data?: NonNullable<Json>
          id?: string
          owner_id?: string
        }
        Relationships: []
      }
      wire_measurements: {
        Row: {
          data: NonNullable<Json>
          id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          id: string
          owner_id: string
        }
        Update: {
          data?: NonNullable<Json>
          id?: string
          owner_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_legacy_finance_account: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      finance_verified: { Args: Record<PropertyKey, never>; Returns: boolean }
      load_finance_database: { Args: Record<PropertyKey, never>; Returns: Json }
      save_finance_database: { Args: { payload: Json }; Returns: undefined }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
