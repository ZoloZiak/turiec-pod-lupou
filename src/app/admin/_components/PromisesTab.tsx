"use client";

import { useState } from "react";
import { Check, Edit2, FileText, Plus, Trash2 } from "lucide-react";
import type { AuthHeaders, PromiseItem } from "../_lib/types";

/** Správa sľubov pre Sľubomer (vytvorenie, úprava, mazanie). */
export default function PromisesTab({
  promises,
  authHeaders,
  onChanged,
}: {
  promises: PromiseItem[];
  authHeaders: AuthHeaders;
  onChanged: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<any>({});
  const [isCreating, setIsCreating] = useState(false);

  const handleSavePromise = async (promise: any, isNew: boolean = false) => {
    try {
      const res = await fetch('/api/admin/promises', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: isNew ? 'CREATE' : 'UPDATE',
          promise
        })
      });
      const json = await res.json();
      if (json.success) {
        alert("Sľub úspešne uložený");
        setEditingId(null);
        setIsCreating(false);
        onChanged();
      } else {
        alert("Chyba pri ukladaní: " + json.error);
      }
    } catch (e) {
      alert("Systémová chyba");
    }
  };

  const handleDeletePromise = async (id: string) => {
    if (!confirm("Naozaj chcete vymazať tento sľub?")) return;
    try {
      const res = await fetch('/api/admin/promises', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'DELETE',
          promise: { id }
        })
      });
      const json = await res.json();
      if (json.success) {
        onChanged();
      }
    } catch (e) {
      alert("Systémová chyba");
    }
  };

  const startEditPromise = (p: any) => {
    setEditingId(p.id);
    setEditForm({ ...p });
    setIsCreating(false);
  };

  const startCreatePromise = () => {
    setIsCreating(true);
    setEditingId(null);
    setEditForm({
      title: "",
      description: "",
      politician_name: "Ján Danko",
      status: "V RIEŠENÍ",
      source_url: "",
      related_transaction_ids: []
    });
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-2xl font-bold text-body">Správa predvolebných sľubov</h2>
          <p className="text-muted text-sm">Aktualizujte a spravujte sľuby, ktoré sa zobrazujú verejnosti.</p>
        </div>
        <button onClick={startCreatePromise} className="bg-amber-500 hover:bg-amber-600 text-white px-4 py-2 rounded-lg font-bold flex items-center gap-2 transition-colors text-sm">
          <Plus className="w-4 h-4" /> Nový Sľub
        </button>
      </div>

      {isCreating && (
        <div className="bg-card p-6 rounded-2xl shadow-sm border border-amber-200 mb-8">
          <h2 className="text-xl font-bold mb-4 text-amber-900">Pridať nový sľub</h2>
          <div className="grid grid-cols-1 gap-4 mb-4">
            <input type="text" placeholder="Názov sľubu (napr. Nová plaváreň)" className="border p-2 rounded text-sm" value={editForm.title} onChange={e => setEditForm({...editForm, title: e.target.value})} />
            <textarea placeholder="Detailný popis" className="border p-2 rounded text-sm" value={editForm.description} onChange={e => setEditForm({...editForm, description: e.target.value})} />
            <div className="flex gap-4">
              <select className="border p-2 rounded flex-1 text-sm" value={editForm.status} onChange={e => setEditForm({...editForm, status: e.target.value})}>
                <option value="SPLNENÉ">SPLNENÉ</option>
                <option value="V RIEŠENÍ">V RIEŠENÍ</option>
                <option value="ZABUDNUTÉ">ZABUDNUTÉ</option>
              </select>
              <input type="text" placeholder="Politik" className="border p-2 rounded flex-1 text-sm" value={editForm.politician_name} onChange={e => setEditForm({...editForm, politician_name: e.target.value})} />
            </div>
            <input type="text" placeholder="Link na zdroj (URL programu)" className="border p-2 rounded text-sm" value={editForm.source_url} onChange={e => setEditForm({...editForm, source_url: e.target.value})} />
            <input type="text" placeholder="Zmluvy (Zadajte ID zmlúv oddelené čiarkou)" className="border p-2 rounded text-sm" value={(editForm.related_transaction_ids || []).join(',')} onChange={e => {
              const ids = e.target.value.split(',').map(i => i.trim()).filter(Boolean);
              setEditForm({...editForm, related_transaction_ids: ids});
            }} />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setIsCreating(false)} className="px-4 py-2 border rounded-lg hover:bg-surface text-sm">Zrušiť</button>
            <button onClick={() => handleSavePromise(editForm, true)} className="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 text-sm font-medium">Vytvoriť sľub</button>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {promises.map(p => (
          <div key={p.id} className="bg-card p-6 rounded-2xl shadow-sm border border-line">
            {editingId === p.id ? (
              <div>
                <input type="text" className="border p-2 rounded w-full mb-2 font-bold text-sm" value={editForm.title} onChange={e => setEditForm({...editForm, title: e.target.value})} />
                <textarea className="border p-2 rounded w-full mb-2 text-sm" value={editForm.description} onChange={e => setEditForm({...editForm, description: e.target.value})} />
                <div className="flex gap-4 mb-2">
                  <select className="border p-2 rounded flex-1 text-sm" value={editForm.status} onChange={e => setEditForm({...editForm, status: e.target.value})}>
                    <option value="SPLNENÉ">SPLNENÉ</option>
                    <option value="V RIEŠENÍ">V RIEŠENÍ</option>
                    <option value="ZABUDNUTÉ">ZABUDNUTÉ</option>
                  </select>
                  <input type="text" className="border p-2 rounded flex-1 text-sm" value={editForm.politician_name} onChange={e => setEditForm({...editForm, politician_name: e.target.value})} />
                </div>
                <input type="text" placeholder="Zdroj URL" className="border p-2 rounded w-full mb-2 text-sm" value={editForm.source_url} onChange={e => setEditForm({...editForm, source_url: e.target.value})} />
                <input type="text" placeholder="Zmluvy (ID oddelené čiarkou)" className="border p-2 rounded w-full mb-4 text-sm" value={(editForm.related_transaction_ids || []).join(',')} onChange={e => {
                  const ids = e.target.value.split(',').map(i => i.trim()).filter(Boolean);
                  setEditForm({...editForm, related_transaction_ids: ids});
                }} />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setEditingId(null)} className="px-4 py-2 border rounded-lg hover:bg-surface text-body text-sm">Zrušiť</button>
                  <button onClick={() => handleSavePromise(editForm, false)} className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 flex items-center gap-1 text-sm font-medium"><Check className="w-4 h-4"/> Uložiť</button>
                </div>
              </div>
            ) : (
              <div className="flex justify-between items-start">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <span className={`px-2 py-1 text-xs font-bold rounded-full ${p.status === 'SPLNENÉ' ? 'bg-emerald-100 text-emerald-800' : p.status === 'V RIEŠENÍ' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800'}`}>
                      {p.status}
                    </span>
                    <h3 className="text-xl font-bold">{p.title}</h3>
                  </div>
                  <p className="text-muted text-sm mb-2">{p.description}</p>
                  <div className="text-xs font-mono text-muted">
                    {p.related_transaction_ids && p.related_transaction_ids.length > 0 && (
                      <span className="flex items-center gap-1"><FileText className="w-3 h-3" /> Prepojených zmlúv: {p.related_transaction_ids.length}</span>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => startEditPromise(p)} className="p-2 text-muted hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"><Edit2 className="w-5 h-5"/></button>
                  <button onClick={() => handleDeletePromise(p.id)} className="p-2 text-muted hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"><Trash2 className="w-5 h-5"/></button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
