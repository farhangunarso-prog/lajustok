import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { useInventory } from '../../state/InventoryContext.tsx';
import { addSupplier } from '../../utils/inventoryEngine.ts';
import { Button } from '../ui/Button.tsx';
import { IntegerField, TextField } from '../ui/Fields.tsx';
import { Modal } from '../ui/Modal.tsx';
import { useToast } from '../ui/Toast.tsx';

interface AddSupplierModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (supplierId: string) => void;
}

export function AddSupplierModal({ open, onClose, onCreated }: AddSupplierModalProps) {
  const { run } = useInventory();
  const { notify } = useToast();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [leadTimeDays, setLeadTimeDays] = useState('3');
  const [errors, setErrors] = useState<Record<string, string>>({});

  function handleClose() {
    setErrors({});
    onClose();
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = run((current) =>
      addSupplier(current, {
        code,
        name,
        contactName,
        phone,
        address,
        leadTimeDays: /^\d+$/.test(leadTimeDays) ? Number(leadTimeDays) : Number.NaN,
      }),
    );

    if (result.ok) {
      setCode('');
      setName('');
      setContactName('');
      setPhone('');
      setAddress('');
      setLeadTimeDays('3');
      setErrors({});
      notify('success', `Supplier "${result.record.name}" (${result.record.code}) berhasil ditambahkan.`);
      onCreated(result.record.id);
      onClose();
      return;
    }

    const nextErrors: Record<string, string> = {};
    for (const err of result.errors) {
      nextErrors[err.field] = err.message;
    }
    setErrors(nextErrors);
    notify('error', result.errors[0]?.message ?? 'Data supplier belum valid.');
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="md"
      title="Tambah Supplier Baru"
      description="Supplier baru langsung tersedia di form Stok Masuk dan Katalog SKU."
      footer={
        <>
          <Button onClick={handleClose}>Batal</Button>
          <Button variant="primary" type="submit" form="add-supplier-form">
            <Building2 aria-hidden="true" className="size-4" />
            Simpan Supplier
          </Button>
        </>
      }
    >
      <form id="add-supplier-form" noValidate onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            label="Kode supplier"
            required
            placeholder="Contoh: SUP-05"
            value={code}
            error={errors.code}
            onChange={(event) => setCode(event.target.value)}
          />
          <IntegerField
            label="Lead time (hari)"
            required
            value={leadTimeDays}
            error={errors.leadTimeDays}
            hint="Estimasi lama pengiriman 1–60 hari."
            onValueChange={setLeadTimeDays}
          />
        </div>
        <TextField
          label="Nama perusahaan / supplier"
          required
          placeholder="Contoh: PT Nusantara Kopi Sejahtera"
          value={name}
          error={errors.name}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            label="Nama kontak (PIC)"
            required
            placeholder="Contoh: Budi Santoso"
            value={contactName}
            error={errors.contactName}
            onChange={(event) => setContactName(event.target.value)}
          />
          <TextField
            label="Telepon / WhatsApp (demo)"
            placeholder="08xx-xxxx-xxxx"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
        </div>
        <TextField
          label="Alamat gudang / kota (opsional)"
          placeholder="Contoh: Bandung, Jawa Barat"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
      </form>
    </Modal>
  );
}
