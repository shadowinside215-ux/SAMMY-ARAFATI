import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import { Plus, Edit2, Trash2, LogOut, Upload, Globe, Link, Download, ShieldCheck, Loader2, MapPin, Image as ImageIcon, RotateCcw } from 'lucide-react';
import { Language } from '../../data/translations';
import { db, auth, logFirestoreError, OperationType } from '../../lib/firebase';
import { signOut } from 'firebase/auth';
import { collection, query, where, getDocs, getDoc, setDoc, addDoc, updateDoc, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { BrandLogo, DEFAULT_LOGO_PATH, setCachedSiteLogoUrl } from '../BrandLogo';

interface Project {
  id: string;
  name: string;
  image: string;
  description: Record<Language, string>;
  website?: string;
  demo?: string;
  maps?: string;
  source?: string;
  type?: 'website' | 'app';
  createdAt?: { toMillis?: () => number };
}

interface ProjectsData {
  websites: Project[];
  apps: Project[];
}

export const AdminDashboard = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<ProjectsData>({ websites: [], apps: [] });
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'websites' | 'apps' | 'settings'>('websites');
  
  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  
  // Form state
  const [formData, setFormData] = useState<Project>({
    id: '',
    name: '',
    image: '',
    description: { en: '', fr: '', ar: '' },
    website: '',
    demo: '',
    maps: '',
    source: ''
  });
  
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string>(DEFAULT_LOGO_PATH);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const [authEmail, setAuthEmail] = useState<string>('');

  useEffect(() => {
    const rawSession = localStorage.getItem('adminSession');
    const token = localStorage.getItem('adminToken');
    
    if (!token && !rawSession && !auth.currentUser) {
      navigate('/admin/login');
      return;
    }

    if (rawSession) {
      try {
        const session = JSON.parse(rawSession);
        if (session.expiresAt && Date.now() > session.expiresAt) {
          localStorage.removeItem('adminSession');
          localStorage.removeItem('adminToken');
          navigate('/admin/login');
          return;
        }
        if (session.user) {
          setAuthEmail(session.user);
        }
      } catch {
        localStorage.removeItem('adminSession');
        localStorage.removeItem('adminToken');
        navigate('/admin/login');
        return;
      }
    } else if (auth.currentUser?.email) {
      setAuthEmail(auth.currentUser.email);
    }
    
    fetchData();
  }, [navigate]);

  const fetchData = async () => {
    try {
      setLoading(true);
      const websitesQuery = query(collection(db, 'projects'), where('type', '==', 'website'));
      const appsQuery = query(collection(db, 'projects'), where('type', '==', 'app'));
      
      const [websitesSnapshot, appsSnapshot, settingsSnap] = await Promise.all([
        getDocs(websitesQuery),
        getDocs(appsQuery),
        getDoc(doc(db, 'settings', 'general')),
      ]);
      
      const websites = websitesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project));
      const apps = appsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project));
      
      const toTime = (val?: { toMillis?: () => number }) =>
        val && typeof val.toMillis === 'function' ? val.toMillis() : 0;

      const sortFn = (a: Project, b: Project) => toTime(b.createdAt) - toTime(a.createdAt);
      websites.sort(sortFn);
      apps.sort(sortFn);
      
      setData({ websites, apps });

      const storedLogo = settingsSnap.exists() ? settingsSnap.data()?.logoUrl : '';
      const resolvedLogo = typeof storedLogo === 'string' && storedLogo.trim() ? storedLogo.trim() : DEFAULT_LOGO_PATH;
      setLogoUrl(resolvedLogo);
      setCachedSiteLogoUrl(resolvedLogo);
    } catch (err) {
      logFirestoreError(err, OperationType.GET, 'projects');
      setNotice({ type: 'error', text: 'Failed to load projects.' });
    } finally {
      setLoading(false);
    }
  };

  const saveData = async (projectData: Project, isNew: boolean) => {
    setSaving(true);
    setNotice(null);
    try {
      const dbData = {
        name: projectData.name,
        image: projectData.image,
        description: projectData.description,
        website: projectData.website || '',
        demo: projectData.demo || '',
        maps: projectData.maps || '',
        source: projectData.source || '',
        type: activeTab === 'websites' ? 'website' : 'app'
      };

      if (isNew) {
        await addDoc(collection(db, 'projects'), {
          ...dbData,
          createdAt: serverTimestamp()
        });
      } else {
        await updateDoc(doc(db, 'projects', projectData.id), dbData);
      }
      
      await fetchData();
      setIsModalOpen(false);
      setNotice({ type: 'success', text: 'Project saved successfully.' });
    } catch (err) {
      console.error('Failed to save data', err);
      setNotice({ type: 'error', text: 'Failed to save data. Check your permissions.' });
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    localStorage.removeItem('adminSession');
    localStorage.removeItem('adminToken');
    try {
      await signOut(auth);
    } catch (e) {
      console.error('Sign-out error:', e);
    }
    navigate('/');
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    setNotice(null);
    
    const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
    const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
    
    if (!cloudName || !uploadPreset) {
      setNotice({ type: 'error', text: 'Cloudinary environment variables are not set. Check .env.example.' });
      setUploadingImage(false);
      return;
    }

    const uploadData = new FormData();
    uploadData.append('file', file);
    uploadData.append('upload_preset', uploadPreset);

    try {
      const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
        method: 'POST',
        body: uploadData
      });
      const resData = await res.json();
      if (resData.secure_url) {
        setFormData(prev => ({ ...prev, image: resData.secure_url }));
      } else {
        setNotice({ type: 'error', text: 'Upload failed: ' + (resData.error?.message || 'Unknown error') });
      }
    } catch (err) {
      console.error('Upload failed', err);
      setNotice({ type: 'error', text: 'Image upload failed.' });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingLogo(true);
    setNotice(null);

    const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
    const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

    if (!cloudName || !uploadPreset) {
      setNotice({ type: 'error', text: 'Cloudinary environment variables are not set. Check .env.example.' });
      setUploadingLogo(false);
      return;
    }

    const uploadData = new FormData();
    uploadData.append('file', file);
    uploadData.append('upload_preset', uploadPreset);

    try {
      const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
        method: 'POST',
        body: uploadData,
      });
      const resData = await res.json();
      if (resData.secure_url) {
        await setDoc(doc(db, 'settings', 'general'), { logoUrl: resData.secure_url }, { merge: true });
        setLogoUrl(resData.secure_url);
        setCachedSiteLogoUrl(resData.secure_url);
        setNotice({ type: 'success', text: 'Website logo updated successfully.' });
      } else {
        setNotice({ type: 'error', text: 'Upload failed: ' + (resData.error?.message || 'Unknown error') });
      }
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'settings/general');
      setNotice({ type: 'error', text: 'Failed to save website logo.' });
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleResetLogo = async () => {
    setUploadingLogo(true);
    setNotice(null);
    try {
      await setDoc(doc(db, 'settings', 'general'), { logoUrl: DEFAULT_LOGO_PATH }, { merge: true });
      setLogoUrl(DEFAULT_LOGO_PATH);
      setCachedSiteLogoUrl(DEFAULT_LOGO_PATH);
      setNotice({ type: 'success', text: 'Restored original SDS website logo.' });
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'settings/general');
      setNotice({ type: 'error', text: 'Failed to reset website logo.' });
    } finally {
      setUploadingLogo(false);
    }
  };

  const openModal = (project?: Project) => {
    setNotice(null);
    if (project) {
      setEditingProject(project);
      setFormData(project);
    } else {
      setEditingProject(null);
      setFormData({
        id: `${activeTab.charAt(0)}${Date.now()}`,
        name: '',
        image: '',
        description: { en: '', fr: '', ar: '' },
        website: '',
        demo: '',
        maps: '',
        source: ''
      });
    }
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'projects', id));
      setPendingDeleteId(null);
      await fetchData();
      setNotice({ type: 'success', text: 'Project deleted.' });
    } catch (error) {
      console.error('Error deleting document:', error);
      setNotice({ type: 'error', text: 'Failed to delete. Check permissions.' });
      setPendingDeleteId(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveData(formData, !editingProject);
  };

  const downloadQRCodeAsPDF = () => {
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });
    
    pdf.setFontSize(22);
    pdf.text("Sami Digital Solutions", 105, 40, { align: 'center' });
    
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.src = 'https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=https://sami-digital-solutions.vercel.app/';
    img.onload = () => {
      pdf.addImage(img, 'PNG', 55, 60, 100, 100);
      pdf.save("sami-digital-solutions-qr.pdf");
    };
    img.onerror = () => {
      setNotice({ type: 'error', text: 'Failed to generate PDF due to image loading error.' });
    };
  };

  if (loading) {
    return <div className="min-h-screen bg-[#090909] flex items-center justify-center text-white"><div className="animate-spin text-[#B30000]">Loading...</div></div>;
  }

  return (
    <div className="min-h-screen bg-[#090909] text-white flex flex-col font-sans">
      <header className="px-8 py-6 border-b border-white/10 flex justify-between items-center bg-[#111]">
        <div className="flex items-center gap-4">
          <BrandLogo size="md" />
          <div className="h-7 w-px bg-[#FF0000]/35 hidden sm:block" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Admin Dashboard</h1>
            <p className="text-white/50 text-sm">Manage your portfolio projects</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#FF0000]/10 border border-[#FF0000]/30 text-[#FF2020] text-xs">
            <ShieldCheck size={14} />
            <span>{authEmail ? `Authenticated: ${authEmail}` : 'Authenticated Admin'}</span>
          </div>
          <button 
            onClick={handleLogout}
            className="flex items-center gap-2 px-4 py-2 bg-white/5 rounded-lg hover:bg-white/10 text-white/70 hover:text-white transition-colors text-sm cursor-pointer"
          >
            <LogOut size={16} /> Logout
          </button>
        </div>
      </header>

      <main className="flex-1 p-8 max-w-7xl mx-auto w-full">
        {notice && (
          <div className={`mb-6 px-4 py-3 rounded-lg border text-sm flex items-center justify-between ${
            notice.type === 'error'
              ? 'bg-[#8B0000]/20 border-[#FF2020]/50 text-[#FF2020]'
              : 'bg-[#111111] border-[#FF0000]/40 text-white'
          }`}>
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-xs text-neutral-400 hover:text-white cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        <div className="flex gap-4 mb-8">
          <button 
            className={`px-6 py-3 rounded-lg font-medium transition-colors cursor-pointer ${activeTab === 'websites' ? 'bg-[#8B0000] text-white' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
            onClick={() => setActiveTab('websites')}
          >
            Websites
          </button>
          <button 
            className={`px-6 py-3 rounded-lg font-medium transition-colors cursor-pointer ${activeTab === 'apps' ? 'bg-[#8B0000] text-white' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
            onClick={() => setActiveTab('apps')}
          >
            Apps
          </button>
          <button 
            className={`px-6 py-3 rounded-lg font-medium transition-colors cursor-pointer ${activeTab === 'settings' ? 'bg-[#8B0000] text-white' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
            onClick={() => setActiveTab('settings')}
          >
            Settings
          </button>
          
          {activeTab !== 'settings' && (
            <button 
              onClick={() => openModal()}
              className="ml-auto flex items-center gap-2 px-6 py-3 bg-white text-black font-semibold rounded-lg hover:bg-white/90 transition-colors cursor-pointer"
            >
              <Plus size={18} /> Add New {activeTab === 'websites' ? 'Website' : 'App'}
            </button>
          )}
        </div>

        {activeTab !== 'settings' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {data[activeTab].map(project => (
              <div key={project.id} className="bg-[#111] rounded-2xl border border-white/10 overflow-hidden flex flex-col">
                <div className="h-48 bg-[#050505] relative border-b border-white/10 flex items-center justify-center p-4">
                   {project.image ? (
                     <img src={project.image} alt={project.name} referrerPolicy="no-referrer" className="w-full h-full object-cover rounded-md" />
                   ) : (
                     <span className="text-white/30 text-sm">No Image</span>
                   )}
                </div>
                <div className="p-5 flex flex-col flex-grow">
                  <h3 className="font-bold text-lg mb-2">{project.name}</h3>
                  <p className="text-white/50 text-sm mb-4 line-clamp-2 flex-grow">{project.description?.en || ''}</p>
                  <div className="flex justify-between items-center mt-auto pt-4 border-t border-white/5">
                    <div className="flex gap-2">
                      <button onClick={() => openModal(project)} className="p-2 text-white/60 hover:text-white hover:bg-white/10 rounded-md transition-colors cursor-pointer" title="Edit">
                        <Edit2 size={16} />
                      </button>
                      <button onClick={() => setPendingDeleteId(project.id)} className="p-2 text-red-500/60 hover:text-red-500 hover:bg-red-500/10 rounded-md transition-colors cursor-pointer" title="Delete">
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <div className="flex gap-2 text-white/40">
                      {(project.website || project.demo) && <Link size={16} />}
                      {project.maps && <MapPin size={16} />}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {data[activeTab].length === 0 && (
              <div className="col-span-full py-12 text-center text-white/40 border border-dashed border-white/10 rounded-2xl">
                No projects added yet. Click "Add New" to get started.
              </div>
            )}
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="max-w-3xl mx-auto bg-[#111] border border-white/10 rounded-2xl p-8">
            <h2 className="text-2xl font-bold mb-8">Settings</h2>
            
            <div className="space-y-12">
              <div className="flex flex-col gap-4 pb-8 border-b border-white/10">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  <ImageIcon size={20} className="text-[#FF2020]" /> Website Logo
                </h3>
                <p className="text-white/50 text-sm">
                  Your SDS brand mark is bundled into the site and displayed seamlessly across the header, footer, and browser tab.
                </p>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 pt-2">
                  <div className="h-20 w-36 bg-[#000000] border border-[#FF0000]/35 flex items-center justify-center overflow-hidden p-2">
                    <img
                      src={logoUrl}
                      alt="Website Logo Preview"
                      referrerPolicy="no-referrer"
                      onError={() => setLogoUrl(DEFAULT_LOGO_PATH)}
                      className="w-full h-full object-cover object-center scale-[1.2] mix-blend-screen"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 px-4 py-2.5 bg-white/5 border border-dashed border-white/20 rounded-lg cursor-pointer hover:bg-white/10 transition-colors text-sm">
                      <Upload size={16} />
                      {uploadingLogo ? 'Updating...' : 'Upload Custom Logo'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleLogoUpload}
                        disabled={uploadingLogo}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleResetLogo}
                      disabled={uploadingLogo}
                      className="flex items-center gap-2 px-4 py-2.5 bg-[#8B0000]/30 border border-[#FF0000]/40 hover:bg-[#8B0000]/50 text-white rounded-lg transition-colors text-sm cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw size={15} /> Restore Default SDS Logo
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-4">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  <Globe size={20} className="text-[#B30000]" /> QR Code
                </h3>
                <p className="text-white/50 text-sm mb-2">Scan this QR code to visit your application.</p>
                <div className="bg-white p-4 rounded-xl self-start flex flex-col items-center gap-4">
                  <img 
                    src="https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=https://sami-digital-solutions.vercel.app/" 
                    alt="QR Code" 
                    referrerPolicy="no-referrer"
                    className="w-48 h-48"
                  />
                  <button 
                    onClick={downloadQRCodeAsPDF}
                    className="flex items-center gap-2 px-4 py-2 bg-[#B30000] text-white font-medium rounded-lg hover:bg-[#990000] transition-colors w-full justify-center cursor-pointer"
                  >
                    <Download size={16} /> Download as PDF
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#111] border border-white/10 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-white/10 flex justify-between items-center bg-[#1a1a1a] flex-shrink-0">
              <h2 className="text-xl font-bold">{editingProject ? 'Edit' : 'Add'} {activeTab === 'websites' ? 'Website' : 'App'}</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-white/50 hover:text-white text-2xl leading-none cursor-pointer">&times;</button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-6 overflow-y-auto">
              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium text-white/80">Name</label>
                <input 
                  type="text" required value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})}
                  className="bg-white/5 border border-white/10 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-[#B30000]"
                />
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium text-white/80">{activeTab === 'websites' ? 'Website URL' : 'Demo URL'}</label>
                <input 
                  type="url" value={activeTab === 'websites' ? formData.website : formData.demo} 
                  onChange={e => activeTab === 'websites' ? setFormData({...formData, website: e.target.value}) : setFormData({...formData, demo: e.target.value})}
                  className="bg-white/5 border border-white/10 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-[#B30000]"
                  placeholder="https://"
                />
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium text-white/80">Google Maps URL</label>
                <input 
                  type="url" value={formData.maps || ''} 
                  onChange={e => setFormData({...formData, maps: e.target.value})}
                  className="bg-white/5 border border-white/10 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-[#FF2020]"
                  placeholder="https://maps.google.com/..."
                />
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium text-white/80">Image Upload (Cloudinary)</label>
                <div className="flex items-center gap-4">
                  <label className="flex items-center justify-center gap-2 px-4 py-3 bg-white/5 border border-dashed border-white/20 rounded-lg cursor-pointer hover:bg-white/10 transition-colors flex-1">
                    <Upload size={16} /> {uploadingImage ? 'Uploading...' : 'Choose Image'}
                    <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                  </label>
                  {formData.image && (
                    <div className="w-16 h-16 rounded-md overflow-hidden bg-black flex-shrink-0 border border-white/10">
                      <img src={formData.image} alt="Preview" className="w-full h-full object-cover" />
                    </div>
                  )}
                </div>
                <p className="text-xs text-white/40 mt-1">Requires VITE_CLOUDINARY_CLOUD_NAME and VITE_CLOUDINARY_UPLOAD_PRESET in .env</p>
              </div>

              <div className="space-y-4">
                <label className="text-sm font-medium text-white/80">Descriptions</label>
                <div className="flex flex-col gap-2">
                  <div className="flex bg-white/5 border border-white/10 rounded-lg overflow-hidden">
                    <span className="bg-white/10 px-3 py-2 flex items-center justify-center text-xs font-bold w-12">EN</span>
                    <textarea 
                      rows={2} value={formData.description?.en || ''} onChange={e => setFormData({...formData, description: {...formData.description, en: e.target.value}})}
                      className="bg-transparent flex-1 px-3 py-2 text-white focus:outline-none text-sm resize-none"
                    />
                  </div>
                  <div className="flex bg-white/5 border border-white/10 rounded-lg overflow-hidden">
                    <span className="bg-white/10 px-3 py-2 flex items-center justify-center text-xs font-bold w-12">FR</span>
                    <textarea 
                      rows={2} value={formData.description?.fr || ''} onChange={e => setFormData({...formData, description: {...formData.description, fr: e.target.value}})}
                      className="bg-transparent flex-1 px-3 py-2 text-white focus:outline-none text-sm resize-none"
                    />
                  </div>
                  <div className="flex bg-white/5 border border-white/10 rounded-lg overflow-hidden">
                    <span className="bg-white/10 px-3 py-2 flex items-center justify-center text-xs font-bold w-12">AR</span>
                    <textarea 
                      rows={2} value={formData.description?.ar || ''} onChange={e => setFormData({...formData, description: {...formData.description, ar: e.target.value}})}
                      className="bg-transparent flex-1 px-3 py-2 text-white focus:outline-none text-sm resize-none text-right" dir="rtl"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-4 mt-2 border-t border-white/10 flex justify-end gap-3 flex-shrink-0">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-3 rounded-lg font-medium text-white/70 hover:text-white bg-white/5 hover:bg-white/10 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={saving || uploadingImage} className="px-6 py-3 rounded-lg font-medium bg-[#B30000] text-white hover:bg-[#e60000] flex items-center gap-2 cursor-pointer">
                  {saving && <Loader2 size={16} className="animate-spin" />} Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {pendingDeleteId && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="bg-[#111] border border-[#FF0000]/40 rounded-2xl w-full max-w-sm p-6 space-y-5">
            <h3 className="text-lg font-bold text-white">Delete Project?</h3>
            <p className="text-sm text-neutral-400">Are you sure you want to delete this project? This action cannot be undone.</p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingDeleteId(null)}
                className="px-4 py-2 rounded-lg text-sm bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDelete(pendingDeleteId)}
                className="px-4 py-2 rounded-lg text-sm bg-[#FF0000] hover:bg-[#FF2020] text-white font-semibold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
