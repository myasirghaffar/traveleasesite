import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
    StarRatingIcon,
    CheckCircleIcon,
    CalendarIcon,
    UserIcon,
    TrustedShieldIcon,
    ReliableSupportIcon,
    XIcon
} from '../../../../assets/icons/icons';
import { useGetHotelByIdQuery, useCreateBookingMutation } from '../../../../services/Api';
import { getImageUrl } from '../../../../services/ApiEndpoints';
import { toast } from 'react-toastify';

const HotelBookingForm = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const { auth } = useSelector((state) => state);
    const [step, setStep] = useState(1);
    const [selectedRoomId, setSelectedRoomId] = useState(null);
    const [formData, setFormData] = useState({
        fullName: '',
        email: '',
        phone: '',
        checkIn: '',
        checkOut: '',
        guests: '2',
        paymentMethod: 'stripe',
        cardNumber: '',
        cardType: 'visa',
        cvc: '',
        expMonth: '',
        expYear: ''
    });
    const [paymentErrors, setPaymentErrors] = useState({
        cardNumber: '',
        cardType: '',
        cvc: '',
        expMonth: '',
        expYear: ''
    });
    const [touchedFields, setTouchedFields] = useState({
        cardNumber: false,
        cvc: false,
        expMonth: false,
        expYear: false
    });

    const { data: hotelData, isLoading: isLoadingHotel, error: hotelError } = useGetHotelByIdQuery(id);
    const [createBooking, { isLoading: isCreatingBooking }] = useCreateBookingMutation();

    // Transform API data - note: API returns { data: { hotel: {...} } }
    const hotelInfo = hotelData?.data?.hotel || hotelData?.data;
    const hotel = hotelInfo ? {
        id: hotelInfo.id,
        name: hotelInfo.name,
        location: hotelInfo.city || hotelInfo.location || 'Unknown',
        rating: hotelInfo.rating?.toString() || '4.5',
        reviews: hotelInfo.total_reviews?.toString() || '0',
        price: parseFloat(hotelInfo.price || hotelInfo.base_price_per_night || 0),
        image: getImageUrl(hotelInfo.cover_image_url) || getImageUrl(hotelInfo.gallery_images?.[0]) || 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&q=80&w=800',
    } : null;

    // Get rooms from API response
    const rooms = hotelInfo?.rooms || [];
    
    // Set default selected room if not set and rooms are available
    useEffect(() => {
        if (rooms.length > 0 && !selectedRoomId) {
            setSelectedRoomId(rooms[0].id);
        }
    }, [rooms, selectedRoomId]);

    // Get selected room data
    const selectedRoom = rooms.find(room => room.id === selectedRoomId) || rooms[0] || null;
    const roomPricePerNight = selectedRoom ? parseFloat(selectedRoom.price_per_night || 0) : hotel?.price || 0;

    // Calculate nights from check-in and check-out dates
    const calculateNights = (checkIn, checkOut) => {
        if (!checkIn || !checkOut) return 0;
        const checkInDate = new Date(checkIn);
        const checkOutDate = new Date(checkOut);
        const diffTime = Math.abs(checkOutDate - checkInDate);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        return diffDays > 0 ? diffDays : 0;
    };

    // Calculate pricing dynamically
    const nights = calculateNights(formData.checkIn, formData.checkOut);
    const roomPrice = roomPricePerNight * nights;
    const taxes = roomPrice * 0.15; // 15% tax (matching backend calculation)
    const serviceFee = 25.00; // Service fee
    const totalPrice = roomPrice + taxes + serviceFee;

    const breadcrumbItems = [
        { label: "Home", path: "/" },
        { label: "Rooms", path: "/hotel-listing" },
        { label: "Booking", path: "#", isActive: true },
    ];

    const handleNext = async (e) => {
        e.preventDefault();
        if (step === 1) {
            setStep(2);
        } else {
            // Final submit - create booking
            // Check if user is authenticated
            if (!auth.isAuthenticated || !auth.user) {
                toast.info('Please sign up or login to complete your booking', {
                    position: 'top-right',
                    autoClose: 3000,
                });
                // Redirect to signup page with return URL
                navigate('/signup', {
                    state: { 
                        from: location.pathname,
                        returnTo: location.pathname + location.search
                    }
                });
                return;
            }

            try {
                if (!selectedRoomId) {
                    toast.error('Please select a room', {
                        position: 'top-right',
                        autoClose: 3000,
                    });
                    return;
                }

                // Validate payment form if credit card method is selected
                if (formData.paymentMethod === 'credit-card') {
                    const isValid = validatePaymentForm();
                    if (!isValid) {
                        toast.error('Please correct the payment information errors', {
                            position: 'top-right',
                            autoClose: 3000,
                        });
                        return;
                    }
                }

                const bookingData = {
                    hotel_id: parseInt(id),
                    room_id: selectedRoomId,
                    check_in_date: formData.checkIn,
                    check_out_date: formData.checkOut,
                    number_of_guests: parseInt(formData.guests),
                    guest_information: {
                        primary: {
                            full_name: formData.fullName,
                            email: formData.email,
                            phone: formData.phone
                        }
                    },
                    payment_method: formData.paymentMethod,
                    terms_accepted: true
                };

                const result = await createBooking({ data: bookingData }).unwrap();
                
                if (result?.data) {
                    toast.success('Booking confirmed successfully!', {
                        position: 'top-right',
                        autoClose: 3000,
                    });
                    navigate('/');
                }
            } catch (error) {
                // Handle 401 Unauthorized error specifically
                if (error?.status === 401 || error?.originalStatus === 401) {
                    toast.error('Your session has expired. Please login again.', {
                        position: 'top-right',
                        autoClose: 3000,
                    });
                    navigate('/signup', {
                        state: { 
                            from: location.pathname,
                            returnTo: location.pathname + location.search
                        }
                    });
                    return;
                }
                
                const errorMessage = error?.data?.error || error?.data?.message || 'Failed to create booking. Please try again.';
                toast.error(errorMessage, {
                    position: 'top-right',
                    autoClose: 5000,
                });
            }
        }
    };

    const handleBack = () => {
        if (step === 2) setStep(1);
        else navigate(-1);
    };

    // Card type detection from BIN (Bank Identification Number)
    const detectCardType = (cardNumber) => {
        const cleaned = cardNumber.replace(/\s/g, '');
        if (!cleaned) return 'visa';

        // Visa: starts with 4
        if (/^4/.test(cleaned)) return 'visa';
        // Mastercard: starts with 5
        if (/^5[1-5]/.test(cleaned)) return 'mastercard';
        // American Express: starts with 34 or 37
        if (/^3[47]/.test(cleaned)) return 'amex';

        return 'visa'; // Default
    };

    // Luhn algorithm validation (ISO/IEC 7812 standard)
    const validateLuhn = (cardNumber) => {
        const cleaned = cardNumber.replace(/\s/g, '');
        if (!cleaned || cleaned.length < 13 || cleaned.length > 19) return false;

        let sum = 0;
        let isEven = false;

        // Process digits from right to left
        for (let i = cleaned.length - 1; i >= 0; i--) {
            let digit = parseInt(cleaned[i], 10);

            if (isEven) {
                digit *= 2;
                if (digit > 9) {
                    digit -= 9;
                }
            }

            sum += digit;
            isEven = !isEven;
        }

        return sum % 10 === 0;
    };

    // Format card number with spaces (XXXX XXXX XXXX XXXX)
    const formatCardNumber = (value) => {
        const cleaned = value.replace(/\s/g, '').replace(/\D/g, '');
        const matches = cleaned.match(/\d{1,4}/g);
        return matches ? matches.join(' ') : cleaned;
    };

    // Validate card number
    const validateCardNumber = (cardNumber) => {
        const cleaned = cardNumber.replace(/\s/g, '');
        if (!cleaned) {
            return 'Card number is required';
        }
        if (cleaned.length < 13 || cleaned.length > 19) {
            return 'Card number must be between 13 and 19 digits';
        }
        if (!/^\d+$/.test(cleaned)) {
            return 'Card number must contain only digits';
        }
        if (!validateLuhn(cardNumber)) {
            return 'Invalid card number. Please check and try again';
        }
        return '';
    };

    // Validate CVC based on card type
    const validateCVC = (cvc, cardType) => {
        if (!cvc) {
            return 'CVC is required';
        }
        if (!/^\d+$/.test(cvc)) {
            return 'CVC must contain only digits';
        }
        const expectedLength = cardType === 'amex' ? 4 : 3;
        if (cvc.length !== expectedLength) {
            return `CVC must be ${expectedLength} digits for ${cardType === 'amex' ? 'American Express' : 'this card type'}`;
        }
        return '';
    };

    // Validate expiration month
    const validateExpMonth = (month) => {
        if (!month) {
            return 'Expiration month is required';
        }
        const monthNum = parseInt(month, 10);
        if (isNaN(monthNum) || monthNum < 1 || monthNum > 12) {
            return 'Month must be between 01 and 12';
        }
        if (month.length !== 2) {
            return 'Month must be 2 digits (01-12)';
        }
        return '';
    };

    // Validate expiration year and combined date
    const validateExpDate = (month, year) => {
        if (!year) {
            return 'Expiration year is required';
        }
        if (!/^\d{4}$/.test(year)) {
            return 'Year must be 4 digits';
        }
        
        const monthNum = parseInt(month, 10);
        const yearNum = parseInt(year, 10);
        const currentDate = new Date();
        const currentYear = currentDate.getFullYear();
        const currentMonth = currentDate.getMonth() + 1;

        if (yearNum < currentYear || (yearNum === currentYear && monthNum < currentMonth)) {
            return 'Card has expired';
        }
        if (yearNum > currentYear + 20) {
            return 'Invalid expiration year';
        }
        return '';
    };

    // Handle card number input
    const handleCardNumberChange = (e) => {
        const formatted = formatCardNumber(e.target.value);
        const cardType = detectCardType(formatted);
        
        setFormData({ 
            ...formData, 
            cardNumber: formatted,
            cardType: cardType
        });

        // Validate and update errors
        if (touchedFields.cardNumber) {
            const error = validateCardNumber(formatted);
            setPaymentErrors({ ...paymentErrors, cardNumber: error });
        }
    };

    // Handle CVC input
    const handleCVCChange = (e) => {
        const value = e.target.value.replace(/\D/g, '').slice(0, 4);
        setFormData({ ...formData, cvc: value });

        if (touchedFields.cvc) {
            const error = validateCVC(value, formData.cardType);
            setPaymentErrors({ ...paymentErrors, cvc: error });
        }
    };

    // Handle expiration month input
    const handleExpMonthChange = (e) => {
        const value = e.target.value.replace(/\D/g, '').slice(0, 2);
        setFormData({ ...formData, expMonth: value });

        if (touchedFields.expMonth) {
            let error = validateExpMonth(value);
            if (!error && formData.expYear) {
                const yearError = validateExpDate(value, formData.expYear);
                if (yearError) {
                    setPaymentErrors({ ...paymentErrors, expMonth: '', expYear: yearError });
                } else {
                    setPaymentErrors({ ...paymentErrors, expMonth: '', expYear: '' });
                }
            } else {
                setPaymentErrors({ ...paymentErrors, expMonth: error });
            }
        }
    };

    // Handle expiration year input
    const handleExpYearChange = (e) => {
        const value = e.target.value.replace(/\D/g, '').slice(0, 4);
        setFormData({ ...formData, expYear: value });

        if (touchedFields.expYear) {
            let error = validateExpDate(formData.expMonth, value);
            setPaymentErrors({ ...paymentErrors, expYear: error });
        }
    };

    // Handle field blur for validation
    const handleFieldBlur = (fieldName) => {
        setTouchedFields({ ...touchedFields, [fieldName]: true });
        
        let error = '';
        switch (fieldName) {
            case 'cardNumber':
                error = validateCardNumber(formData.cardNumber);
                setPaymentErrors({ ...paymentErrors, cardNumber: error });
                break;
            case 'cvc':
                error = validateCVC(formData.cvc, formData.cardType);
                setPaymentErrors({ ...paymentErrors, cvc: error });
                break;
            case 'expMonth':
                error = validateExpMonth(formData.expMonth);
                if (!error && formData.expYear) {
                    const yearError = validateExpDate(formData.expMonth, formData.expYear);
                    setPaymentErrors({ 
                        ...paymentErrors, 
                        expMonth: error,
                        expYear: yearError || paymentErrors.expYear
                    });
                } else {
                    setPaymentErrors({ ...paymentErrors, expMonth: error });
                }
                break;
            case 'expYear':
                error = validateExpDate(formData.expMonth, formData.expYear);
                setPaymentErrors({ ...paymentErrors, expYear: error });
                break;
            default:
                break;
        }
    };

    // Check if payment form is valid (without side effects)
    const isPaymentFormValid = () => {
        if (formData.paymentMethod !== 'credit-card') {
            return true; // No validation needed for other payment methods
        }
        
        const errors = {
            cardNumber: validateCardNumber(formData.cardNumber),
            cvc: validateCVC(formData.cvc, formData.cardType),
            expMonth: validateExpMonth(formData.expMonth),
            expYear: validateExpDate(formData.expMonth, formData.expYear)
        };

        return !Object.values(errors).some(error => error !== '');
    };

    // Validate all payment fields and set errors/touched
    const validatePaymentForm = () => {
        if (formData.paymentMethod !== 'credit-card') {
            return true; // No validation needed for other payment methods
        }
        
        const errors = {
            cardNumber: validateCardNumber(formData.cardNumber),
            cvc: validateCVC(formData.cvc, formData.cardType),
            expMonth: validateExpMonth(formData.expMonth),
            expYear: validateExpDate(formData.expMonth, formData.expYear)
        };
        
        setPaymentErrors(errors);
        setTouchedFields({
            cardNumber: true,
            cvc: true,
            expMonth: true,
            expYear: true
        });

        return !Object.values(errors).some(error => error !== '');
    };

    const renderStep1Header = () => (
        <div className="mb-10">
            <nav className="flex items-center gap-2 mb-4" aria-label="Breadcrumb">
                {breadcrumbItems.map((item, index) => (
                    <React.Fragment key={index}>
                        <span
                            className={`text-[14.5px] font-normal font-['Inter'] ${item.isActive ? "text-gray-900 font-semibold" : "text-gray-500 cursor-pointer hover:text-blue-500"}`}
                            onClick={() => !item.isActive && navigate(item.path)}
                        >
                            {item.label}
                        </span>
                        {index < breadcrumbItems.length - 1 && (
                            <span className="text-gray-400 text-xs">/</span>
                        )}
                    </React.Fragment>
                ))}
            </nav>
            <h1 className="text-gray-900 text-[37.4px] font-bold font-['Inter'] leading-[41.5px] mb-2 tracking-tight">
                Complete Your Booking
            </h1>
            <p className="text-gray-600 text-[16.6px] font-normal font-['Inter'] leading-[24.9px]">
                {step === 1 ? "Fill in your details to secure your reservation" : "Add your payment detail and pay now"}
            </p>
        </div>
    );

    if (isLoadingHotel) {
        return (
            <div className="min-h-screen pb-20 pt-12 flex items-center justify-center">
                <p className="text-gray-500">Loading hotel details...</p>
            </div>
        );
    }

    if (hotelError || !hotel) {
        return (
            <div className="min-h-screen pb-20 pt-12 flex items-center justify-center">
                <div className="text-center">
                    <p className="text-red-500 mb-4">Error loading hotel details.</p>
                    <button
                        onClick={() => navigate(-1)}
                        className="text-blue-500 hover:underline"
                    >
                        Back to listings
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen pb-20 pt-12">
            <div className="max-w-[1240px] mx-auto px-4 lg:px-8">
                {renderStep1Header()}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                    {/* Main Form Area */}
                    <div className="lg:col-span-2 space-y-6">
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8">
                            {step === 1 ? (
                                <form onSubmit={handleNext} className="space-y-8">
                                    <section>
                                        <h2 className="text-gray-900 text-xl font-bold font-['Inter'] mb-1">Guest Information</h2>
                                        <p className="text-gray-500 text-sm mb-6">Please provide your contact details</p>

                                        <div className="space-y-4">
                                            <div>
                                                <label className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2">
                                                    Full Name <span className="text-red-500">*</span>
                                                </label>
                                                <div className="relative group">
                                                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors">
                                                        <UserIcon className="w-5 h-5" />
                                                    </span>
                                                    <input
                                                        type="text"
                                                        placeholder="John Doe"
                                                        required
                                                        className="w-full bg-white border border-gray-200 rounded-xl py-4 pl-12 pr-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter']"
                                                        value={formData.fullName}
                                                        onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2">
                                                        Email Address <span className="text-red-500">*</span>
                                                    </label>
                                                    <div className="relative group">
                                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors">
                                                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></svg>
                                                        </span>
                                                        <input
                                                            type="email"
                                                            placeholder="john@example.com"
                                                            required
                                                            className="w-full bg-white border border-gray-200 rounded-xl py-4 pl-12 pr-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter']"
                                                            value={formData.email}
                                                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                                        />
                                                    </div>
                                                </div>
                                                <div>
                                                    <label className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2">
                                                        Phone Number <span className="text-red-500">*</span>
                                                    </label>
                                                    <div className="relative group">
                                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors">
                                                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                                                        </span>
                                                        <input
                                                            type="tel"
                                                            placeholder="+1 (555) 000-0000"
                                                            required
                                                            className="w-full bg-white border border-gray-200 rounded-xl py-4 pl-12 pr-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter']"
                                                            value={formData.phone}
                                                            onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </section>

                                    <hr className="border-gray-100" />

                                    <section>
                                        <h2 className="text-gray-900 text-xl font-bold font-['Inter'] mb-6">Booking Details</h2>
                                        <div className="space-y-6">
                                            {rooms.length > 1 && (
                                                <div>
                                                    <label className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2">
                                                        Select Room <span className="text-red-500">*</span>
                                                    </label>
                                                    <div className="relative group">
                                                        <select
                                                            className="w-full bg-white border border-gray-200 rounded-xl py-4 px-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter'] appearance-none"
                                                            value={selectedRoomId || ''}
                                                            onChange={(e) => setSelectedRoomId(parseInt(e.target.value))}
                                                        >
                                                            {rooms.map((room) => (
                                                                <option key={room.id} value={room.id}>
                                                                    {room.name || 'Standard Room'} - ${parseFloat(room.price_per_night || 0).toFixed(2)}/night
                                                                </option>
                                                            ))}
                                                        </select>
                                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                                                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
                                                        </span>
                                                    </div>
                                                </div>
                                            )}

                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2">
                                                        Check-in Date <span className="text-red-500">*</span>
                                                    </label>
                                                    <div className="relative group">
                                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors">
                                                            <CalendarIcon className="w-5 h-5" />
                                                        </span>
                                                        <input
                                                            type="date"
                                                            required
                                                            className="w-full bg-white border border-gray-200 rounded-xl py-4 pl-12 pr-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter']"
                                                            value={formData.checkIn}
                                                            onChange={(e) => setFormData({ ...formData, checkIn: e.target.value })}
                                                            min={new Date().toISOString().split('T')[0]}
                                                        />
                                                    </div>
                                                </div>
                                                <div>
                                                    <label className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2">
                                                        Check-out Date <span className="text-red-500">*</span>
                                                    </label>
                                                    <div className="relative group">
                                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors">
                                                            <CalendarIcon className="w-5 h-5" />
                                                        </span>
                                                        <input
                                                            type="date"
                                                            required
                                                            className="w-full bg-white border border-gray-200 rounded-xl py-4 pl-12 pr-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter']"
                                                            value={formData.checkOut}
                                                            onChange={(e) => setFormData({ ...formData, checkOut: e.target.value })}
                                                            min={formData.checkIn || new Date().toISOString().split('T')[0]}
                                                        />
                                                    </div>
                                                </div>
                                            </div>

                                            <div>
                                                <label className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2">
                                                    Number of Guests <span className="text-red-500">*</span>
                                                </label>
                                                <div className="relative group">
                                                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors">
                                                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                                                    </span>
                                                    <select
                                                        className="w-full bg-white border border-gray-200 rounded-xl py-4 pl-12 pr-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter'] appearance-none"
                                                        value={formData.guests}
                                                        onChange={(e) => setFormData({ ...formData, guests: e.target.value })}
                                                    >
                                                        <option value="1">1 Guest</option>
                                                        <option value="2">2 Guests</option>
                                                        <option value="3">3 Guests</option>
                                                        <option value="4">4 Guests</option>
                                                        <option value="5">5+ Guests</option>
                                                    </select>
                                                    <span className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                                                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    </section>
                                    <button type="submit" className="hidden">Submit Hidden</button>
                                </form>
                            ) : (
                                <div className="space-y-8">
                                    <section>
                                        <h2 className="text-gray-900 text-xl font-bold font-['Inter'] mb-1">Add Payment Method</h2>
                                        <p className="text-gray-500 text-sm mb-8">Please provide your payment details</p>

                                        <div className="mb-8">
                                            <label className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-4">
                                                Select Payment Method <span className="text-red-500">*</span>
                                            </label>
                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                {['stripe', 'paypal', 'credit-card'].map((method) => (
                                                    <button
                                                        key={method}
                                                        type="button"
                                                        onClick={() => setFormData({ ...formData, paymentMethod: method })}
                                                        className={`flex flex-col items-center justify-center p-8 rounded-2xl border-2 transition-all ${formData.paymentMethod === method ? 'border-blue-500 bg-blue-50 shadow-md shadow-blue-500/10' : 'border-gray-200 hover:border-gray-300 bg-gray-50/50'}`}
                                                        aria-label={`Select ${method} payment method`}
                                                        aria-pressed={formData.paymentMethod === method}
                                                    >
                                                        {method === 'stripe' && <span className="text-3xl font-bold text-[#635BFF] font-['Inter']">stripe</span>}
                                                        {method === 'paypal' && (
                                                            <div className="flex flex-col items-center gap-1">
                                                                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                                                                    <path d="M20.067 8.478c.492.88.556 2.014.3 3.327-.74 3.806-3.276 5.12-6.514 5.12h-.5a.805.805 0 0 0-.794.68l-.04.22-.63 3.993-.028.15a.806.806 0 0 1-.795.68H8.334a.68.68 0 0 1-.672-.78l.001-.005.002-.01.63-3.993.04-.22a.805.805 0 0 1 .794-.68h.5c3.238 0 5.774-1.314 6.514-5.12.256-1.313.192-2.446-.3-3.327z" fill="#139AD6" />
                                                                    <path d="M18.76 8.05c-.152-.043-.307-.082-.465-.117a7.374 7.374 0 0 0-1.475-.142h-4.667a.805.805 0 0 0-.794.68l-.952 6.04-.028.177a.805.805 0 0 1 .794-.68h.5c3.238 0 5.774-1.314 6.514-5.12.256-1.313.192-2.446-.3-3.327a3.995 3.995 0 0 0-.127-.51z" fill="#263B80" />
                                                                </svg>
                                                                <span className="text-sm font-bold text-gray-900 mt-1">Paypal</span>
                                                            </div>
                                                        )}
                                                        {method === 'credit-card' && (
                                                            <div className="flex flex-col items-center gap-2">
                                                                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-900" aria-hidden="true">
                                                                    <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
                                                                    <line x1="1" y1="10" x2="23" y2="10" />
                                                                </svg>
                                                                <span className="text-sm font-bold text-gray-900">Credit Card</span>
                                                            </div>
                                                        )}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Credit Card Form - Only show for credit-card payment method */}
                                        {formData.paymentMethod === 'credit-card' && (
                                            <div className="space-y-6">
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                    <div>
                                                        <label 
                                                            htmlFor="cardNumber"
                                                            className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2"
                                                        >
                                                            Card Number <span className="text-red-500">*</span>
                                                        </label>
                                                        <div className="relative">
                                                            <input
                                                                id="cardNumber"
                                                                name="cardNumber"
                                                                type="text"
                                                                inputMode="numeric"
                                                                autoComplete="cc-number"
                                                                placeholder="1234 5678 9012 3456"
                                                                maxLength={19}
                                                                required
                                                                className={`w-full bg-white border rounded-xl py-4 px-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter'] ${
                                                                    touchedFields.cardNumber && paymentErrors.cardNumber 
                                                                        ? 'border-red-500 focus:border-red-500 focus:ring-red-500/10' 
                                                                        : 'border-gray-200'
                                                                }`}
                                                                value={formData.cardNumber}
                                                                onChange={handleCardNumberChange}
                                                                onBlur={() => handleFieldBlur('cardNumber')}
                                                                aria-invalid={touchedFields.cardNumber && !!paymentErrors.cardNumber}
                                                                aria-describedby={touchedFields.cardNumber && paymentErrors.cardNumber ? 'cardNumber-error' : undefined}
                                                            />
                                                            {/* Card Type Icon Indicator */}
                                                            {formData.cardNumber && (
                                                                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true">
                                                                    {formData.cardType === 'visa' && (
                                                                        <span className="text-xl font-bold text-[#1434CB]">VISA</span>
                                                                    )}
                                                                    {formData.cardType === 'mastercard' && (
                                                                        <span className="text-xs font-bold text-[#EB001B]">MC</span>
                                                                    )}
                                                                    {formData.cardType === 'amex' && (
                                                                        <span className="text-xs font-bold text-[#006FCF]">AMEX</span>
                                                                    )}
                                                                </span>
                                                            )}
                                                        </div>
                                                        {touchedFields.cardNumber && paymentErrors.cardNumber && (
                                                            <p 
                                                                id="cardNumber-error"
                                                                className="mt-1 text-xs text-red-500 font-medium"
                                                                role="alert"
                                                            >
                                                                {paymentErrors.cardNumber}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <div>
                                                        <label 
                                                            htmlFor="cardType"
                                                            className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2"
                                                        >
                                                            Card Type <span className="text-gray-400 text-xs normal-case">(Auto-detected)</span>
                                                        </label>
                                                        <div className="relative group">
                                                            <select
                                                                id="cardType"
                                                                name="cardType"
                                                                autoComplete="cc-type"
                                                                className="w-full bg-white border border-gray-200 rounded-xl py-4 px-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter'] appearance-none"
                                                                value={formData.cardType}
                                                                onChange={(e) => setFormData({ ...formData, cardType: e.target.value })}
                                                                aria-label="Card type"
                                                            >
                                                                <option value="visa">Visa</option>
                                                                <option value="mastercard">Mastercard</option>
                                                                <option value="amex">American Express</option>
                                                            </select>
                                                            <span className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400" aria-hidden="true">
                                                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                    <div>
                                                        <label 
                                                            htmlFor="cvc"
                                                            className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2"
                                                        >
                                                            {formData.cardType === 'amex' ? 'CVV' : 'CVC'} <span className="text-red-500">*</span>
                                                        </label>
                                                        <input
                                                            id="cvc"
                                                            name="cvc"
                                                            type="text"
                                                            inputMode="numeric"
                                                            autoComplete="cc-csc"
                                                            placeholder={formData.cardType === 'amex' ? '1234' : '123'}
                                                            maxLength={4}
                                                            required
                                                            className={`w-full bg-white border rounded-xl py-4 px-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter'] ${
                                                                touchedFields.cvc && paymentErrors.cvc 
                                                                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/10' 
                                                                    : 'border-gray-200'
                                                            }`}
                                                            value={formData.cvc}
                                                            onChange={handleCVCChange}
                                                            onBlur={() => handleFieldBlur('cvc')}
                                                            aria-invalid={touchedFields.cvc && !!paymentErrors.cvc}
                                                            aria-describedby={touchedFields.cvc && paymentErrors.cvc ? 'cvc-error' : undefined}
                                                        />
                                                        {touchedFields.cvc && paymentErrors.cvc && (
                                                            <p 
                                                                id="cvc-error"
                                                                className="mt-1 text-xs text-red-500 font-medium"
                                                                role="alert"
                                                            >
                                                                {paymentErrors.cvc}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <div>
                                                        <label 
                                                            htmlFor="expMonth"
                                                            className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2"
                                                        >
                                                            Expiration Month <span className="text-red-500">*</span>
                                                        </label>
                                                        <input
                                                            id="expMonth"
                                                            name="expMonth"
                                                            type="text"
                                                            inputMode="numeric"
                                                            autoComplete="cc-exp-month"
                                                            placeholder="MM"
                                                            maxLength={2}
                                                            required
                                                            className={`w-full bg-white border rounded-xl py-4 px-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter'] ${
                                                                touchedFields.expMonth && paymentErrors.expMonth 
                                                                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/10' 
                                                                    : 'border-gray-200'
                                                            }`}
                                                            value={formData.expMonth}
                                                            onChange={handleExpMonthChange}
                                                            onBlur={() => handleFieldBlur('expMonth')}
                                                            aria-invalid={touchedFields.expMonth && !!paymentErrors.expMonth}
                                                            aria-describedby={touchedFields.expMonth && paymentErrors.expMonth ? 'expMonth-error' : undefined}
                                                        />
                                                        {touchedFields.expMonth && paymentErrors.expMonth && (
                                                            <p 
                                                                id="expMonth-error"
                                                                className="mt-1 text-xs text-red-500 font-medium"
                                                                role="alert"
                                                            >
                                                                {paymentErrors.expMonth}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <div>
                                                        <label 
                                                            htmlFor="expYear"
                                                            className="block text-gray-700 text-xs font-bold font-['Inter'] uppercase tracking-wider mb-2"
                                                        >
                                                            Expiration Year <span className="text-red-500">*</span>
                                                        </label>
                                                        <input
                                                            id="expYear"
                                                            name="expYear"
                                                            type="text"
                                                            inputMode="numeric"
                                                            autoComplete="cc-exp-year"
                                                            placeholder="YYYY"
                                                            maxLength={4}
                                                            required
                                                            className={`w-full bg-white border rounded-xl py-4 px-4 text-gray-900 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-['Inter'] ${
                                                                touchedFields.expYear && paymentErrors.expYear 
                                                                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/10' 
                                                                    : 'border-gray-200'
                                                            }`}
                                                            value={formData.expYear}
                                                            onChange={handleExpYearChange}
                                                            onBlur={() => handleFieldBlur('expYear')}
                                                            aria-invalid={touchedFields.expYear && !!paymentErrors.expYear}
                                                            aria-describedby={touchedFields.expYear && paymentErrors.expYear ? 'expYear-error' : undefined}
                                                        />
                                                        {touchedFields.expYear && paymentErrors.expYear && (
                                                            <p 
                                                                id="expYear-error"
                                                                className="mt-1 text-xs text-red-500 font-medium"
                                                                role="alert"
                                                            >
                                                                {paymentErrors.expYear}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                                                    <div className="flex items-start gap-3">
                                                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600 mt-0.5 flex-shrink-0" aria-hidden="true">
                                                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                                        </svg>
                                                        <div>
                                                            <p className="text-blue-900 text-xs font-semibold mb-1">Secure Payment</p>
                                                            <p className="text-blue-700 text-xs">Your payment information is encrypted and secure. We use industry-standard SSL encryption to protect your data.</p>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* Payment Gateway Info for Stripe/PayPal */}
                                        {(formData.paymentMethod === 'stripe' || formData.paymentMethod === 'paypal') && (
                                            <div className="bg-blue-50 border border-blue-200 rounded-xl p-6">
                                                <div className="flex items-start gap-4">
                                                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-blue-600 mt-0.5 flex-shrink-0" aria-hidden="true">
                                                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                                    </svg>
                                                    <div>
                                                        <p className="text-blue-900 text-sm font-bold mb-2">
                                                            {formData.paymentMethod === 'stripe' ? 'Stripe Secure Checkout' : 'PayPal Secure Checkout'}
                                                        </p>
                                                        <p className="text-blue-700 text-xs leading-relaxed">
                                                            You will be redirected to {formData.paymentMethod === 'stripe' ? 'Stripe' : 'PayPal'} secure payment page to complete your transaction. 
                                                            Your card details will be processed securely by {formData.paymentMethod === 'stripe' ? 'Stripe' : 'PayPal'} and are never stored on our servers.
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        <div className="mt-6">
                                            <button
                                                type="button"
                                                onClick={handleNext}
                                                disabled={isCreatingBooking || (formData.paymentMethod === 'credit-card' && !isPaymentFormValid())}
                                                className="w-full md:w-auto bg-blue-500 text-white px-10 py-4 rounded-xl font-bold hover:bg-blue-600 transition-all shadow-lg shadow-blue-500/20 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
                                                aria-label="Complete payment and submit booking"
                                            >
                                                {isCreatingBooking ? 'Processing...' : 'Pay Now'}
                                            </button>
                                        </div>
                                    </section>
                                </div>
                            )}
                        </div>

                        {/* Features Footer Area (Snippet 1 Style) */}
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 grid grid-cols-1 md:grid-cols-3 gap-8">
                            <div className="flex items-center gap-4">
                                <div className="p-3 bg-blue-50 rounded-full">
                                    <TrustedShieldIcon className="w-6 h-6 text-blue-500" />
                                </div>
                                <div>
                                    <h4 className="text-gray-900 text-sm font-bold">Secure Booking</h4>
                                    <p className="text-gray-500 text-xs">SSL encrypted transactions</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-4">
                                <div className="p-3 bg-green-50 rounded-full">
                                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-500"><path d="M12 2v4" /><path d="m16.2 7.8 2.9-2.9" /><path d="M18 12h4" /><path d="m16.2 16.2 2.9 2.9" /><path d="M12 18v4" /><path d="m4.9 19.1 2.9-2.9" /><path d="M2 12h4" /><path d="m4.9 4.9 2.9 2.9" /></svg>
                                </div>
                                <div>
                                    <h4 className="text-gray-900 text-sm font-bold">Flexible Cancellation</h4>
                                    <p className="text-gray-500 text-xs">Free cancellation available</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-4">
                                <div className="p-3 bg-purple-50 rounded-full">
                                    <ReliableSupportIcon className="w-6 h-6 text-purple-500" />
                                </div>
                                <div>
                                    <h4 className="text-gray-900 text-sm font-bold">24/7 Support</h4>
                                    <p className="text-gray-500 text-xs">Always here to help you</p>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Right Column: Booking Summary */}
                    <div className="lg:col-span-1">
                        <div className="sticky top-24 space-y-4">
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 overflow-hidden">
                                <h3 className="text-gray-900 text-xl font-bold font-['Inter'] mb-6">Booking Summary</h3>

                                <div className="flex gap-4 mb-8">
                                    <img
                                        src={hotel.image}
                                        alt={hotel.name}
                                        className="w-20 h-20 rounded-xl object-cover shadow-sm"
                                    />
                                    <div>
                                        <h4 className="text-gray-900 font-bold font-['Inter'] leading-tight">{hotel.name}</h4>
                                        {selectedRoom && (
                                            <p className="text-gray-600 text-xs font-medium mt-1">{selectedRoom.name || 'Standard Room'}</p>
                                        )}
                                        <div className="flex items-center gap-1 text-gray-500 mt-1">
                                            <StarRatingIcon className="w-3 h-3 text-yellow-500" />
                                            <span className="text-xs font-medium">{hotel.rating} • {hotelInfo?.category || 'Hotel'}</span>
                                        </div>
                                        {nights > 0 && (
                                            <div className="flex items-center gap-1.5 text-gray-500 mt-1">
                                                <CalendarIcon className="w-3.5 h-3.5" />
                                                <span className="text-xs font-normal">{nights} {nights === 1 ? 'Night' : 'Nights'}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <hr className="border-gray-50 mb-6" />

                                <div className="space-y-4 mb-8">
                                    {nights > 0 ? (
                                        <>
                                            <div className="flex justify-between text-sm">
                                                <span className="text-gray-500 font-medium">
                                                    ${roomPricePerNight.toFixed(2)} × {nights} {nights === 1 ? 'night' : 'nights'}
                                                </span>
                                                <span className="text-gray-900 font-bold">${roomPrice.toFixed(2)}</span>
                                            </div>
                                            <div className="flex justify-between text-sm">
                                                <span className="text-gray-500 font-medium">Service Fee</span>
                                                <span className="text-gray-900 font-bold">${serviceFee.toFixed(2)}</span>
                                            </div>
                                            <div className="flex justify-between text-sm">
                                                <span className="text-gray-500 font-medium">Taxes (15%)</span>
                                                <span className="text-gray-900 font-bold">${taxes.toFixed(2)}</span>
                                            </div>
                                        </>
                                    ) : (
                                        <div className="text-center py-4">
                                            <p className="text-gray-500 text-sm">Please select check-in and check-out dates to see pricing</p>
                                        </div>
                                    )}
                                </div>

                                {nights > 0 && (
                                    <div className="flex justify-between items-center mb-10">
                                        <span className="text-gray-900 text-lg font-bold">Total</span>
                                        <span className="text-blue-500 text-2xl font-extrabold">${totalPrice.toFixed(2)}</span>
                                    </div>
                                )}

                                {step === 1 && (
                                    <div className="space-y-4">
                                        <button
                                            onClick={handleNext}
                                            disabled={!formData.checkIn || !formData.checkOut || !formData.fullName || !formData.email}
                                            className="w-full bg-blue-500 text-white py-4 rounded-xl font-bold hover:bg-blue-600 transition-all shadow-lg shadow-blue-500/20 active:scale-[0.98] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <CheckCircleIcon className="w-5 h-5 text-white" />
                                            Confirm Booking
                                        </button>
                                        <button
                                            onClick={handleBack}
                                            className="w-full bg-white border border-gray-200 text-gray-600 py-4 rounded-xl font-bold hover:bg-gray-50 transition-all flex items-center justify-center gap-2"
                                        >
                                            <XIcon className="w-4 h-4" />
                                            Cancel
                                        </button>
                                    </div>
                                )}

                                <div className="mt-8 flex items-center justify-center gap-2 text-gray-400 text-xs">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                                    <span className="font-semibold text-green-600/70">Secure Payment Processing</span>
                                </div>
                            </div>

                            {/* Info Card */}
                            <div className="bg-blue-50 rounded-2xl p-6 border border-blue-100 flex gap-4">
                                <div className="bg-blue-500 rounded-full p-2 h-fit mt-1">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
                                </div>
                                <div>
                                    <h5 className="text-blue-900 text-sm font-bold mb-1">Cancellation Policy</h5>
                                    <p className="text-blue-700/80 text-[11px] leading-relaxed">
                                        Free cancellation up to 48 hours before check-in. After that, a one-night fee applies.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default HotelBookingForm;
